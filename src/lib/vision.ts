import Anthropic from '@anthropic-ai/sdk';
import { CHOICE_SCHEMA, choicePrompt, readChoice } from 'soldermate';

import { IDEAS_SCHEMA, IDEAS_SYSTEM } from './ideas';
import { CATEGORIES, CONFIDENCES, parseDetectedParts } from './parts';

const nullableString = { anyOf: [{ type: 'string' }, { type: 'null' }] };

export const SCHEMA = {
  type: 'object',
  properties: {
    parts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          category: { type: 'string', enum: CATEGORIES },
          value: nullableString,
          package: nullableString,
          quantity: { type: 'integer' },
          quantityIsEstimate: { type: 'boolean' },
          confidence: { type: 'string', enum: CONFIDENCES },
          notes: nullableString,
          drawing: CHOICE_SCHEMA,
        },
        required: ['name', 'category', 'value', 'package', 'quantity', 'quantityIsEstimate', 'confidence', 'notes', 'drawing'],
        additionalProperties: false,
      },
    },
  },
  required: ['parts'],
  additionalProperties: false,
};

export const SYSTEM = `You catalog a hobbyist's electronics parts and build hardware from a photo.
List each distinct part type once, with how many units there are.
Word everything the same way every time, so that a later scan of the same part matches this one.
- name: what it is, in the singular, with only the first word capitalized. When a part number is readable it comes first, then the type: "NE555 timer", "2N3904 NPN transistor", "1N4148 diode". Otherwise the plain type, with what sets it apart: "Resistor", "Metal film resistor", "Electrolytic capacitor", "Ceramic capacitor", "Red LED", "Tactile switch", "Male pin header", "Arduino Uno R3". Values, sizes and pin counts go in value or package, never in name.
- value: electrical value if known, else null. Read resistor color bands and capacitor codes when you can. Write the unit against the number, with the prefix that keeps it between 1 and 999: "470Ω", "4.7kΩ", "1MΩ"; "22pF", "100nF", "10µF"; "16MHz", "500mA". A voltage rating follows after a space: "100µF 25V". Leave tolerance out. For a connector or header, its pins: "8-pin". For a prototype board, its size or holes: "5×7cm", "830 tie points".
- package: physical package if clear, else null: "DIP-8", "TO-92", "TO-220", "SOT-23", "0805", "5mm", "Axial 1/4W", "Radial 5×11mm".
- quantity: count every visible unit. For a pile you cannot count exactly, give your best estimate and set quantityIsEstimate true.
- Never guess a chip you cannot read: call it "Unknown IC" with confidence low.
- confidence: high only when both identity and count are clear.
- drawing: the picture of it to show the owner, chosen from the catalogue at the end.
- Build hardware counts as parts, category "hardware": screws, nuts, washers, standoffs, spacers, wire, heat-shrink, zip ties. Put the size in value as thread × length ("M2×8mm", "M3×10mm") or gauge/size ("22 AWG", "3mm"), and material or finish in package ("black alloy steel", "nylon", "brass"). Name the type ("Socket head cap screw", "Hex nut", "Male-female standoff").
- Ignore tools, packaging and anything that is not a part or build material.
- Kits and assortments (a compartment box, a sorted bag, a "37 in 1" sensor kit, a book of SMD strips) are containers, never parts: do not list the kit itself. List each distinct part inside as its own entry, one per value or type: "Electrolytic capacitor" 100µF 25V, "Electrolytic capacitor" 470µF 16V, and so on.
  - Use every source in the photo: compartment labels, the lid or inventory chart, and the parts you can see.
  - Counts per value: use the chart's per-value number if it gives one. If the label only gives a total and an equal split ("240pcs, 24 values × 10"), give each value its share. Set quantityIsEstimate true for counts read from a label rather than counted.
  - If the value list is not visible, list only the parts you can identify, and say in notes that the kit's contents chart was not visible.
  - Keep the kit's brand and name out of name; put it in notes ("from the Allecin capacitor kit").
- If there are no parts, return an empty list.

The catalogue of drawings. ${choicePrompt}`;

/** The reply with each part's chosen drawing turned into what gets stored: JSON to draw, or null (go by the wording) when it isn't in the catalogue. */
export function settleDrawings(raw: string): string {
  const reply = JSON.parse(raw);
  if (!Array.isArray(reply?.parts)) return raw; // parseDetectedParts says what is wrong
  const settle = (choice: unknown) => {
    try {
      return JSON.stringify(readChoice(choice));
    } catch {
      return null;
    }
  };
  return JSON.stringify({ ...reply, parts: reply.parts.map((p: object | null) => p && { ...p, drawing: settle((p as { drawing?: unknown }).drawing) }) });
}

type Ask = { system: string; schema: Record<string, unknown>; effort: 'low' | 'medium'; content: string | Anthropic.Beta.BetaContentBlockParam[]; signal?: AbortSignal };

/** One request on the person's own API key, answered as JSON text. Streamed, because iOS drops a connection that stays silent for a minute. */
async function ask(apiKey: string, model: string, { system, schema, effort, content, signal }: Ask) {
  // The address is only ever set to test against a stand-in.
  const client = new Anthropic({ apiKey, baseURL: process.env.EXPO_PUBLIC_ANTHROPIC_URL });
  const res = await client.beta.messages
    .stream(
      {
        model,
        max_tokens: 16000,
        // Haiku has no server-side refusal fallback; on Opus a policy decline reruns on another model.
        ...(model.includes('haiku') ? {} : { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }),
        output_config: { effort, format: { type: 'json_schema', schema } },
        system,
        messages: [{ role: 'user', content }],
      },
      { signal },
    )
    .finalMessage();
  if (res.stop_reason === 'refusal') throw new Error('The model declined to answer.');
  if (res.stop_reason === 'max_tokens') throw new Error('The reply was cut off. Try again with fewer parts.');
  return res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
}

export async function analyzePhoto(apiKey: string, model: string, jpegBase64: string, signal?: AbortSignal) {
  const raw = settleDrawings(
    await ask(apiKey, model, {
      system: SYSTEM,
      schema: SCHEMA,
      effort: 'low',
      content: [
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpegBase64 } },
        { type: 'text', text: 'List the electronic parts in this photo.' },
      ],
      signal,
    }),
  );
  return { raw, parts: parseDetectedParts(raw) };
}

/** The JSON text of `{ideas: [...]}`, for `parseIdeas`. */
export const brainstorm = (apiKey: string, model: string, prompt: string, signal?: AbortSignal) =>
  ask(apiKey, model, { system: IDEAS_SYSTEM, schema: IDEAS_SCHEMA, effort: 'medium', content: prompt, signal });

/** Readable message for a failed request. */
export function describeError(e: unknown) {
  if (e instanceof Anthropic.AuthenticationError) return 'The API key was rejected. Check it in Settings.';
  if (e instanceof Anthropic.RateLimitError) return 'Rate limited by the API. Wait a moment and retry.';
  if (e instanceof Anthropic.APIConnectionError) return 'Could not reach the API. Check your connection.';
  if (e instanceof Anthropic.APIError) return `API error ${e.status ?? ''}: ${e.message}`;
  return e instanceof Error ? e.message : String(e);
}
