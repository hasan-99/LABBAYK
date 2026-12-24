// What keeps an order built from a partner store tied to that store, from the basket to the server.
// Pure functions only, so scripts/test-store-order-link.mjs can test them directly.

/**
 * The store's part of the request after the customer typed in the field.
 *
 * The basket writes the item lines at the start of the request (`block`) and the customer may type around them.
 * The order used to stay tied to its store only while those lines were untouched: a note typed after a price
 * dropped the tie silently and the order went out as an ordinary one. Now the tie holds while any item line is
 * left; it ends only when the customer removes them all.
 *
 * `previous` is the text the block was the start of, `next` the text after the edit. Returns the block as it is
 * now, or null when no item line is left.
 */
export function editedOrderBlock(previous: string, block: string, next: string): string | null {
  if (!block) return null;
  if (next.startsWith(block)) return block; // typed after the lines: nothing about them changed
  const hasLine = (text: string) => /(^|\n)[ \t]*•/.test(text);
  const rest = previous.startsWith(block) ? previous.slice(block.length) : null;
  // The edit was inside the lines: what followed them is still the end of the text.
  if (rest !== null && next.length >= rest.length && next.endsWith(rest)) {
    const candidate = next.slice(0, next.length - rest.length);
    return hasLine(candidate) ? candidate : null;
  }
  // Both parts changed at once (a paste, a cut across them): the store's part runs to the last item line.
  const lines = next.split('\n');
  let last = -1;
  lines.forEach((line, index) => { if (line.trimStart().startsWith('•')) last = index; });
  if (last < 0) return null;
  return lines.slice(0, last + 1).join('\n') + (last < lines.length - 1 ? '\n' : '');
}

export type NewOrderArgs = { p_idempotency_key: string; p_address_id: string; p_request_text: string; p_is_urgent: boolean; p_loyalty_discount_tier_points: number };
export type NewOrderRequest =
  | { fn: 'create_store_order'; args: NewOrderArgs & { p_store_id: string } }
  | { fn: 'create_customer_order'; args: NewOrderArgs };

/** The one server call a new order makes. A draft that carries a store always goes to that store. */
export const newOrderRequest = (storeId: string | null | undefined, args: NewOrderArgs): NewOrderRequest =>
  storeId ? { fn: 'create_store_order', args: { p_store_id: storeId, ...args } } : { fn: 'create_customer_order', args };

/**
 * Sends a new order. A store order that fails stays a store order: it is never sent again as an ordinary one
 * (that lost its store, and the administration had to tie it back by hand). The same request key is used on
 * every try, so the server keeps one order however often it is sent.
 */
export function sendNewOrder<T>(
  call: (request: NewOrderRequest) => PromiseLike<T>,
  retry: (run: () => PromiseLike<T>) => Promise<{ result: T; unsure: boolean }>,
  storeId: string | null | undefined,
  args: NewOrderArgs,
): Promise<{ result: T; unsure: boolean }> {
  const request = newOrderRequest(storeId, args);
  return retry(() => call(request));
}

/** The server has no way to take a store order right now (the function is missing or its definition is not loaded). */
export const storeOrderUnavailable = (message: string | null | undefined) => /create_store_order|schema cache|Could not find the function/i.test(message ?? '');
