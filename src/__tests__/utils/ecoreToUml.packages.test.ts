import { ecoreToUml } from '../../utils/ecoreToUml';

const eClass = (name: string) => `<eClassifiers xsi:type="ecore:EClass" name="${name}"/>`;
const NS = 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"';

describe('ecoreToUml – package paths', () => {
  it('leaves classes of the single root package without a path', () => {
    const { classes } = ecoreToUml(`<ecore:EPackage ${NS} name="root">${eClass('Top')}</ecore:EPackage>`);
    expect(classes[0].packagePath).toBeUndefined();
  });

  it('records nested sub-packages, outermost first', () => {
    const { classes } = ecoreToUml(`<ecore:EPackage ${NS} name="root">
      ${eClass('Top')}
      <eSubpackages name="blocks">
        ${eClass('Block')}
        <eSubpackages name="ports">${eClass('Port')}</eSubpackages>
      </eSubpackages>
    </ecore:EPackage>`);
    const pathOf = (name: string) => classes.find(c => c.name === name)?.packagePath;
    expect(pathOf('Top')).toBeUndefined();
    expect(pathOf('Block')).toEqual(['blocks']);
    expect(pathOf('Port')).toEqual(['blocks', 'ports']);
  });

  it('keeps the package names when a file holds several root packages', () => {
    const { classes } = ecoreToUml(`<xmi:XMI xmlns:xmi="http://www.omg.org/XMI" ${NS}>
      <ecore:EPackage name="first">${eClass('A')}</ecore:EPackage>
      <ecore:EPackage name="second">${eClass('B')}</ecore:EPackage>
    </xmi:XMI>`);
    expect(classes.find(c => c.name === 'A')?.packagePath).toEqual(['first']);
    expect(classes.find(c => c.name === 'B')?.packagePath).toEqual(['second']);
  });
});
