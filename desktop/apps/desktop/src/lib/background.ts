const gradients = {
  Horizontal: 'linear-gradient(90deg in srgb, ',
  Vertical: 'linear-gradient(180deg in srgb, ',
  Radial: 'radial-gradient(circle closest-side in srgb, ',
} as const;

export type GradientType = keyof typeof gradients;
export const gradientTypes = Object.keys(gradients) as GradientType[];

export function parseGradient(value?: string) {
  if (!value) return null;
  const type = gradientTypes.find(key => value.startsWith(gradients[key]));
  if (!type) return null;
  const match = /^(#[\da-f]{6}), (#[\da-f]{6})\)$/i.exec(value.slice(gradients[type].length));
  return match ? {type, stops: [match[1]!, match[2]!] as [string, string]} : null;
}

export function gradientBackground(type: GradientType, start: string, end: string) {
  return `${gradients[type]}${start}, ${end})`;
}
