const TEMPLATE_NUMBERS: Readonly<Record<string, number>> = {
  template1: 1,
  template2: 2,
  template3: 3,
  template4: 4,
  template5: 5,
  template6: 6,
  template7: 7,
  template8: 8,
  template9: 9,
  template10: 10,
  template11: 11,
};

export function templateNumberForOption(option: unknown): number {
  return typeof option === "string" && Object.hasOwn(TEMPLATE_NUMBERS, option)
    ? TEMPLATE_NUMBERS[option]
    : 1;
}

export function usesAtrioTemplate(template: number): boolean {
  return template === 7 || template === 8 || template === 9;
}

export function usesBrandedPage(template: number): boolean {
  return usesAtrioTemplate(template) || template === 10 || template === 11;
}
