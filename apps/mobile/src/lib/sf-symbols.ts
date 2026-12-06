import type { AndroidSymbol, SFSymbol } from 'expo-symbols';

// iOS needs an SF Symbol for every Material name the store screens use; unmapped names fall back to a plain circle.
const SF: Partial<Record<AndroidSymbol, SFSymbol>> = {
  storefront: 'storefront.fill', delete: 'trash', person: 'person.fill', info: 'info.circle', edit: 'pencil', call: 'phone.fill',
  arrow_forward: 'arrow.right', arrow_drop_down: 'chevron.down', restaurant: 'fork.knife', bakery_dining: 'birthday.cake.fill',
  shopping_cart: 'cart.fill', local_cafe: 'cup.and.saucer.fill', icecream: 'snowflake', light_mode: 'sun.max.fill', dark_mode: 'moon.fill',
  receipt_long: 'list.bullet.rectangle', history: 'clock.arrow.circlepath', restaurant_menu: 'fork.knife',
};
export const sfName = (name: AndroidSymbol): SFSymbol => SF[name] ?? 'circle';
