// Checks for the «صير سائق توصيل» form (also enforced again by submit_driver_application on the server).

export type DriverVehicle = 'none' | 'bicycle' | 'motorcycle' | 'car';

export const asciiDigits = (value: string) => value.replace(/[٠-٩۰-۹]/g, (digit) => String('٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹'.indexOf(digit) % 10));
/** 9XXXXXXXX from what the person typed (accepts a leading 0, 963 or 00963), or null. */
export function syrianMobile(value: string): string | null {
  let digits = asciiDigits(value).replace(/\D/g, '');
  if (digits.startsWith('00963')) digits = digits.slice(5);
  else if (digits.startsWith('963')) digits = digits.slice(3);
  else if (digits.startsWith('0')) digits = digits.slice(1);
  return /^9\d{8}$/.test(digits) ? digits : null;
}
export const cleanName = (value: string) => value.trim().replace(/\s+/g, ' ');

export type DriverApplicationDraft = { firstName: string; lastName: string; age: string; phone: string; hasVehicle: boolean | null; vehicle: DriverVehicle };
export type DriverApplicationErrors = Partial<Record<'firstName' | 'lastName' | 'age' | 'phone' | 'vehicle', string>>;
export function validateDriverApplication(draft: DriverApplicationDraft): DriverApplicationErrors {
  const errors: DriverApplicationErrors = {};
  const first = cleanName(draft.firstName); const last = cleanName(draft.lastName);
  if (first.length < 2 || first.length > 40) errors.firstName = 'اكتب اسمك (حرفين على الأقل).';
  if (last.length < 2 || last.length > 40) errors.lastName = 'اكتب كنيتك (حرفين على الأقل).';
  const age = Number(asciiDigits(draft.age).replace(/\D/g, ''));
  if (!draft.age.trim() || !Number.isInteger(age) || age < 18 || age > 80) errors.age = 'العمر لازم يكون بين 18 و 80 سنة.';
  if (!syrianMobile(draft.phone)) errors.phone = 'اكتب رقم موبايل سوري، مثل 0933 123 456.';
  if (draft.hasVehicle === null) errors.vehicle = 'اختار إذا عندك وسيلة توصيل أو لا.';
  else if (draft.hasVehicle && draft.vehicle === 'none') errors.vehicle = 'اختار نوع الوسيلة.';
  return errors;
}

