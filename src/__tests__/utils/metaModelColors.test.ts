import { cardColor, darken, metaModelDisplayColor } from '../../utils/metaModelColors';

describe('metaModelDisplayColor', () => {
  it('uses the named domain palette when a domain is set', () => {
    expect(metaModelDisplayColor('pcm', 'other.ecore')).toBe(cardColor('pcm'));
    expect(metaModelDisplayColor('pcm', 'other.ecore')).toBe('#fca5a5');
  });

  it('falls back to the file name so VSUM cards stay unique without a domain', () => {
    expect(metaModelDisplayColor(undefined, 'families.ecore'))
      .toBe(cardColor('families.ecore'));
    expect(metaModelDisplayColor(undefined, 'families.ecore'))
      .not.toBe(metaModelDisplayColor(undefined, 'persons.ecore'));
  });

  it('matches VSUM card color for the same domain or file name', () => {
    expect(metaModelDisplayColor('target')).toBe(cardColor('target'));
    expect(metaModelDisplayColor(undefined, 'model.ecore'))
      .toBe(cardColor('model.ecore'));
  });
});

describe('darken', () => {
  it('subtracts from each RGB channel', () => {
    expect(darken('#ffffff', 16)).toBe('#efefef');
  });
});

describe('cardColor with --v-domain-* variables', () => {
  const root = document.documentElement;

  afterEach(() => {
    ['cad', 'pcm', 'sim'].forEach(key => root.style.removeProperty(`--v-domain-${key}`));
  });

  it('keeps the built-in palette when no variable is set', () => {
    expect(cardColor('pcm')).toBe('#fca5a5');
    expect(cardColor()).toBe('#bfdbfe');
  });

  it('uses a variable for a domain without a built-in color', () => {
    root.style.setProperty('--v-domain-cad', '#a5cff5');
    expect(cardColor('cad')).toBe('#a5cff5');
    expect(cardColor(' CAD ')).toBe('#a5cff5');
    expect(metaModelDisplayColor('cad', 'brake.ecore')).toBe('#a5cff5');
  });

  it('lets a variable override a built-in color', () => {
    root.style.setProperty('--v-domain-pcm', '#123456');
    expect(cardColor('pcm')).toBe('#123456');
  });

  it('normalizes short and upper-case hex so darken still works', () => {
    root.style.setProperty('--v-domain-sim', '#9CD');
    expect(cardColor('sim')).toBe('#99ccdd');
    expect(darken(cardColor('sim'), 16)).toBe('#89bccd');
  });

  it('ignores values that are not hex colors', () => {
    root.style.setProperty('--v-domain-pcm', 'rgb(1, 2, 3)');
    expect(cardColor('pcm')).toBe('#fca5a5');
  });

  it('keeps the hash fallback for unknown domains', () => {
    root.style.setProperty('--v-domain-cad', '#a5cff5');
    expect(cardColor('families.ecore')).not.toBe('#a5cff5');
    expect(cardColor('families.ecore')).toBe(cardColor('families.ecore'));
  });
});
