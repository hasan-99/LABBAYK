import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

// iOS needs an SF Symbol for every Material name the store screens use. A name that is not listed here cannot be
// passed to sfName (a compile error), so an icon can no longer turn into an empty circle on the iPhone.
const SF = {
  storefront: 'storefront.fill', delete: 'trash', person: 'person.fill', info: 'info.circle', edit: 'pencil', call: 'phone.fill',
  add: 'plus', chevron_left: 'chevron.left',
  arrow_forward: 'arrow.right', arrow_drop_down: 'chevron.down', restaurant: 'fork.knife', bakery_dining: 'birthday.cake.fill',
  shopping_cart: 'cart.fill', local_cafe: 'cup.and.saucer.fill', icecream: 'snowflake', light_mode: 'sun.max.fill', dark_mode: 'moon.fill',
  receipt_long: 'list.bullet.rectangle', history: 'clock.arrow.circlepath', restaurant_menu: 'fork.knife',
} as const satisfies Partial<Record<AndroidSymbol, SFSymbol>>;
export type MappedSymbol = keyof typeof SF;
export const sfName = (name: MappedSymbol): SFSymbol => SF[name];
