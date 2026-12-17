import { ecoreToUml, UMLClass, UMLModel } from '../../utils/ecoreToUml';
import { umlToEcore } from '../../utils/umlToEcore';

const GENMODEL = 'http://www.eclipse.org/emf/2002/GenModel';

const SYSML = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="sysml" nsURI="http://example.org/sysml" nsPrefix="sysml">
  <eAnnotations source="http://example.org/tool">
    <details key="generated" value="true"/>
  </eAnnotations>
  <eClassifiers xsi:type="ecore:EClass" name="System" eSuperTypes="#//blocks/Block other.ecore#//Named">
    <eAnnotations source="${GENMODEL}">
      <details key="documentation" value="First line&#xA;second line"/>
    </eAnnotations>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="title" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="kind" eType="#//Kind"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="parent" eType="#//System"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="ports" upperBound="-1" eType="#//blocks/ports/Port" containment="true"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EEnum" name="Kind">
    <eLiterals name="HARDWARE"/>
    <eLiterals name="SOFTWARE" value="1"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EDataType" name="Version" instanceClassName="java.lang.String"/>
  <eSubpackages name="blocks" nsURI="http://example.org/sysml/blocks" nsPrefix="blocks">
    <eClassifiers xsi:type="ecore:EClass" name="Block" abstract="true">
      <eOperations name="describe" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString">
        <eAnnotations source="${GENMODEL}">
          <details key="body" value="return name;"/>
        </eAnnotations>
        <eParameters name="other" eType="#//blocks/ports/Port"/>
      </eOperations>
    </eClassifiers>
    <eSubpackages name="ports" nsURI="http://example.org/sysml/ports" nsPrefix="ports">
      <eClassifiers xsi:type="ecore:EClass" name="Port">
        <eStructuralFeatures xsi:type="ecore:EAttribute" name="width" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EInt"/>
        <eStructuralFeatures xsi:type="ecore:EAttribute" name="height" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EInt"/>
      </eClassifiers>
    </eSubpackages>
  </eSubpackages>
</ecore:EPackage>
`;

function parse(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'text/xml');
}

function classElement(xml: string, name: string): Element {
  const element = Array.from(parse(xml).getElementsByTagName('eClassifiers'))
    .find(candidate => candidate.getAttribute('name') === name);
  if (!element) throw new Error(`No class ${name}`);
  return element;
}

function packageOf(xml: string, className: string): string | null {
  return classElement(xml, className).parentElement?.getAttribute('name') ?? null;
}

function edit(model: UMLModel, className: string, change: (cls: UMLClass) => UMLClass): UMLModel {
  return {
    ...model,
    classes: model.classes.map(cls => (cls.name === className ? change(cls) : cls)),
  };
}

function classId(model: UMLModel, name: string): string {
  const cls = model.classes.find(item => item.name === name);
  if (!cls) throw new Error(`No class ${name}`);
  return cls.id;
}

/** Renames a class and leaves its id, so a later save still finds the original element. */
function rename(model: UMLModel, oldName: string, newName: string): UMLModel {
  return {
    ...model,
    classes: model.classes.map(cls => (cls.name === oldName ? { ...cls, name: newName } : cls)),
  };
}

/** Compare two reads without the ids that are new every time a file is parsed. */
function comparableModel(model: UMLModel): unknown {
  const nameOf = new Map(model.classes.map(cls => [cls.id, cls.name]));
  return {
    classes: model.classes.map(({ id: _id, originId: _origin, x: _x, y: _y, ...cls }) => ({
      ...cls,
      attributes: cls.attributes.map(({ id: _attrId, originId: _attrOrigin, ...attribute }) => attribute),
      operations: cls.operations.map(({ id: _opId, originId: _opOrigin, ...operation }) => operation),
    })),
    relationships: model.relationships.map(({ id: _id, originId: _origin, sourceId, targetId, ...rel }) => ({
      ...rel,
      source: nameOf.get(sourceId),
      target: nameOf.get(targetId),
    })),
  };
}

describe('umlToEcore with the loaded file', () => {
  it('keeps everything the UML editor does not show when nothing changed', () => {
    const xml = umlToEcore(ecoreToUml(SYSML), SYSML);

    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n')).toBe(true);
    expect(xml).toContain('<eAnnotations source="http://example.org/tool">');
    expect(xml).toContain('<eClassifiers xsi:type="ecore:EEnum" name="Kind">');
    expect(xml).toContain('<eLiterals name="SOFTWARE" value="1"/>');
    expect(xml).toContain('name="Version" instanceClassName="java.lang.String"');
    expect(xml).toContain('name="kind" eType="#//Kind"');
    expect(xml).toContain('name="parent" eType="#//System"');
    expect(xml).toContain('<details key="body" value="return name;"/>');
    expect(xml).toContain('eSuperTypes="#//blocks/Block other.ecore#//Named"');
    expect(xml).toContain('value="First line&#xA;second line"');
    expect(packageOf(xml, 'Block')).toBe('blocks');
    expect(packageOf(xml, 'Port')).toBe('ports');
    expect(comparableModel(ecoreToUml(xml))).toEqual(comparableModel(ecoreToUml(SYSML)));
  });

  it('changes an attribute in its sub-package and leaves the rest of the class alone', () => {
    const model = edit(ecoreToUml(SYSML), 'Port', cls => ({
      ...cls,
      attributes: cls.attributes.map(attribute => (
        attribute.name === 'width' ? { ...attribute, name: 'breadth', type: 'Double' } : attribute
      )),
    }));

    const xml = umlToEcore(model, SYSML);

    expect(packageOf(xml, 'Port')).toBe('ports');
    expect(xml).toContain(
      'name="breadth" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EDouble"',
    );
    expect(xml).toContain('name="height" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EInt"');
    expect(xml).toContain('nsURI="http://example.org/sysml/ports"');
  });

  it('renames a class in a sub-package and updates every reference to it', () => {
    const model = rename(ecoreToUml(SYSML), 'Port', 'Connector');

    const xml = umlToEcore(model, SYSML);

    expect(packageOf(xml, 'Connector')).toBe('ports');
    expect(xml).toContain('name="ports" upperBound="-1" eType="#//blocks/ports/Connector"');
    expect(xml).toContain('<eParameters name="other" eType="#//blocks/ports/Connector"/>');
    expect(xml).not.toContain('#//blocks/ports/Port');
    expect(classElement(xml, 'Connector').children).toHaveLength(2);
  });

  it('swaps the names of two classes without mixing up their references', () => {
    const swapped = rename(rename(rename(ecoreToUml(SYSML), 'Block', 'Tmp'), 'Port', 'Block'), 'Tmp', 'Port');

    const xml = umlToEcore(swapped, SYSML);

    expect(packageOf(xml, 'Port')).toBe('blocks');
    expect(packageOf(xml, 'Block')).toBe('ports');
    expect(xml).toContain('eSuperTypes="#//blocks/Port other.ecore#//Named"');
    expect(xml).toContain('eType="#//blocks/ports/Block" containment="true"');
  });

  it('adds a new class to the root package and points at classes in sub-packages by path', () => {
    const model = ecoreToUml(SYSML);
    const newClass: UMLClass = {
      id: 'Sensor',
      name: 'Sensor',
      isAbstract: false,
      isInterface: false,
      attributes: [{ id: 'Sensor-1', name: 'range', type: 'Int', visibility: '+' }],
      operations: [],
      x: 0,
      y: 0,
    };
    const xml = umlToEcore({
      classes: [...model.classes, newClass],
      relationships: [
        ...model.relationships,
        { id: 'rel-new-1', sourceId: newClass.id, targetId: classId(model, 'Block'), type: 'inheritance' },
        { id: 'rel-new-2', sourceId: newClass.id, targetId: classId(model, 'Port'), type: 'association', label: 'port' },
      ],
    }, SYSML);

    expect(packageOf(xml, 'Sensor')).toBe('sysml');
    expect(classElement(xml, 'Sensor').getAttribute('eSuperTypes')).toBe('#//blocks/Block');
    expect(xml).toContain('name="port" eType="#//blocks/ports/Port"');
    const reloaded = ecoreToUml(xml);
    expect(reloaded.relationships).toContainEqual(expect.objectContaining({
      sourceId: classId(reloaded, 'Sensor'),
      targetId: classId(reloaded, 'Port'),
      type: 'association',
      label: 'port',
    }));
  });

  it('removes deleted classes, attributes and references but keeps the others', () => {
    const model = ecoreToUml(SYSML);
    const withoutPort = edit(
      { ...model, classes: model.classes.filter(cls => cls.name !== 'Port') },
      'System',
      cls => ({ ...cls, attributes: [] }),
    );
    const xml = umlToEcore({
      ...withoutPort,
      relationships: withoutPort.relationships.filter(rel => rel.targetId !== classId(model, 'Port')),
    }, SYSML);

    expect(xml).not.toContain('name="Port"');
    expect(xml).not.toContain('name="title"');
    expect(xml).not.toContain('name="ports" upperBound');
    expect(xml).toContain('name="kind" eType="#//Kind"');
    expect(xml).toContain('name="parent" eType="#//System"');
    expect(xml).toContain('<eSubpackages name="ports" nsURI="http://example.org/sysml/ports" nsPrefix="ports"/>');
  });

  it('drops a removed super type and keeps one from another file', () => {
    const model = ecoreToUml(SYSML);
    const xml = umlToEcore({
      ...model,
      relationships: model.relationships.filter(rel => rel.type !== 'inheritance'),
    }, SYSML);

    expect(classElement(xml, 'System').getAttribute('eSuperTypes')).toBe('other.ecore#//Named');
  });

  it('changes documentation without losing an operation body', () => {
    const model = edit(ecoreToUml(SYSML), 'Block', cls => ({
      ...cls,
      operations: cls.operations.map(operation => ({ ...operation, documentation: 'Describes it.' })),
    }));

    const xml = umlToEcore(model, SYSML);

    const details = Array.from(classElement(xml, 'Block').getElementsByTagName('details'))
      .map(detail => `${detail.getAttribute('key')}=${detail.getAttribute('value')}`);
    expect(details).toEqual(['body=return name;', 'documentation=Describes it.']);
  });

  it('turns a composition into an association and changes its multiplicity', () => {
    const model = ecoreToUml(SYSML);
    const parent = model.relationships.find(rel => rel.label === 'parent');
    expect(parent).toBeUndefined();
    const ports = model.relationships.find(rel => rel.label === 'ports')!;
    const xml = umlToEcore({
      ...model,
      relationships: model.relationships.map(rel => (
        rel.id === ports.id ? { ...rel, type: 'association', targetMultiplicity: '1..*' } : rel
      )),
    }, SYSML);

    const reference = Array.from(classElement(xml, 'System').children)
      .find(child => child.getAttribute('name') === 'ports')!;
    expect(reference.hasAttribute('containment')).toBe(false);
    expect(reference.getAttribute('lowerBound')).toBe('1');
    expect(reference.getAttribute('upperBound')).toBe('-1');
  });

  it('keeps a class element that was renamed and renamed back as it was', () => {
    const loaded = ecoreToUml(SYSML);
    const model = rename(rename(loaded, 'System', 'Plant'), 'Plant', 'System');

    expect(model.classes.find(cls => cls.name === 'System')?.originId).toBe('System');
    expect(comparableModel(model)).toEqual(comparableModel(loaded));
    expect(umlToEcore(model, SYSML)).toBe(umlToEcore(loaded, SYSML));
  });

  it('writes a new file with one package when there is no readable original', () => {
    const xml = umlToEcore(ecoreToUml(SYSML), 'not xml');

    expect(xml).toContain('<ecore:EPackage');
    expect(xml).not.toContain('eSubpackages');
  });

  describe('references between features and same-named classes', () => {
    const OPPOSITES = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="lib" nsURI="http://example.org/lib" nsPrefix="lib">
  <eClassifiers xsi:type="ecore:EClass" name="Library">
    <eStructuralFeatures xsi:type="ecore:EReference" name="books" upperBound="-1" eType="#//Book" eOpposite="#//Book/library"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Book">
    <eStructuralFeatures xsi:type="ecore:EReference" name="library" eType="#//Library" eOpposite="#//Library/books"/>
  </eClassifiers>
  <eSubpackages name="a">
    <eClassifiers xsi:type="ecore:EClass" name="Item">
      <eStructuralFeatures xsi:type="ecore:EReference" name="owner" eType="#//Library"/>
    </eClassifiers>
  </eSubpackages>
  <eSubpackages name="b">
    <eClassifiers xsi:type="ecore:EClass" name="Item">
      <eStructuralFeatures xsi:type="ecore:EReference" name="book" eType="#//Book"/>
    </eClassifiers>
  </eSubpackages>
</ecore:EPackage>
`;

    function referenceOf(xml: string, owner: string, name: string): Element | undefined {
      return Array.from(classElement(xml, owner).children)
        .find(child => child.getAttribute('name') === name);
    }

    it('moves eOpposite paths along when a class is renamed', () => {
      const xml = umlToEcore(rename(ecoreToUml(OPPOSITES), 'Book', 'Volume'), OPPOSITES);

      expect(referenceOf(xml, 'Library', 'books')?.getAttribute('eOpposite')).toBe('#//Volume/library');
      expect(referenceOf(xml, 'Volume', 'library')?.getAttribute('eOpposite')).toBe('#//Library/books');
    });

    it('updates the opposite when a reference is renamed and drops it when one is deleted', () => {
      const model = ecoreToUml(OPPOSITES);
      const books = model.relationships.find(rel => rel.label === 'books')!;
      const library = model.relationships.find(rel => rel.label === 'library')!;
      const relabelled = umlToEcore({
        ...model,
        relationships: model.relationships.map(rel => (rel.id === books.id ? { ...rel, label: 'volumes' } : rel)),
      }, OPPOSITES);
      const deleted = umlToEcore({
        ...model,
        relationships: model.relationships.filter(rel => rel.id !== library.id),
      }, OPPOSITES);

      expect(referenceOf(relabelled, 'Book', 'library')?.getAttribute('eOpposite')).toBe('#//Library/volumes');
      expect(referenceOf(deleted, 'Book', 'library')).toBeUndefined();
      expect(referenceOf(deleted, 'Library', 'books')?.hasAttribute('eOpposite')).toBe(false);
    });

    it('leaves the references of same-named classes in different packages where they are', () => {
      const model = edit(ecoreToUml(OPPOSITES), 'Library', cls => ({ ...cls, isAbstract: true }));

      const xml = umlToEcore(model, OPPOSITES);

      const items = Array.from(parse(xml).getElementsByTagName('eClassifiers'))
        .filter(element => element.getAttribute('name') === 'Item')
        .map(element => Array.from(element.children).map(child => child.getAttribute('name')));
      expect(items).toEqual([['owner'], ['book']]);
    });

    it('keeps line breaks in new documentation', () => {
      const model = edit(ecoreToUml(OPPOSITES), 'Library', cls => ({ ...cls, documentation: 'One\nTwo' }));

      const reloaded = ecoreToUml(umlToEcore(model, OPPOSITES));

      expect(reloaded.classes.find(cls => cls.name === 'Library')?.documentation).toBe('One\nTwo');
    });
  });

  describe('deleting classes and references into this file', () => {
    const SHOP = `<?xml version="1.0" encoding="UTF-8"?>
<ecore:EPackage xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore" name="shop" nsURI="http://example.org/shop" nsPrefix="shop">
  <eClassifiers xsi:type="ecore:EClass" name="Order" eSuperTypes="shop.ecore#//Base http://example.org/shop#//Tracked">
    <eOperations name="customer" eType="#//Customer">
      <eParameters name="since" eType="ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EDate"/>
    </eOperations>
    <eOperations name="assign">
      <eParameters name="to" eType="#//Customer"/>
    </eOperations>
    <eStructuralFeatures xsi:type="ecore:EReference" name="buyer" eType="#//Customer" eOpposite="#//Customer/orders"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Customer">
    <eStructuralFeatures xsi:type="ecore:EReference" name="orders" upperBound="-1" eType="#//Order" eOpposite="#//Order/buyer"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Base"/>
  <eClassifiers xsi:type="ecore:EClass" name="Tracked"/>
</ecore:EPackage>
`;

    it('removes what still points at a deleted class', () => {
      const model = ecoreToUml(SHOP);
      const xml = umlToEcore({
        classes: model.classes.filter(cls => cls.name !== 'Customer'),
        relationships: model.relationships.filter(rel => (
          rel.sourceId !== classId(model, 'Customer') && rel.targetId !== classId(model, 'Customer')
        )),
      }, SHOP, { fileName: 'shop.ecore' });

      expect(xml).not.toContain('Customer');
      const order = classElement(xml, 'Order');
      const operations = Array.from(order.getElementsByTagName('eOperations'));
      expect(operations.map(op => [op.getAttribute('name'), op.getAttribute('eType'), op.children.length]))
        .toEqual([['customer', null, 1], ['assign', null, 0]]);
    });

    it('renames super types written with the file name or the nsURI', () => {
      const model = rename(rename(ecoreToUml(SHOP), 'Base', 'Entity'), 'Tracked', 'Audited');

      const xml = umlToEcore(model, SHOP, { fileName: 'models/shop.ecore' });

      expect(classElement(xml, 'Order').getAttribute('eSuperTypes'))
        .toBe('shop.ecore#//Entity http://example.org/shop#//Audited');
    });

    it('drops a super type written with the file name once it is removed', () => {
      const model = ecoreToUml(SHOP);
      const xml = umlToEcore({
        ...model,
        relationships: model.relationships.filter(rel => !(
          rel.type === 'inheritance' && rel.targetId === classId(model, 'Base')
        )),
      }, SHOP, { fileName: 'shop.ecore' });

      expect(classElement(xml, 'Order').getAttribute('eSuperTypes')).toBe('http://example.org/shop#//Tracked');
    });

    it('does not let a new class with the name of a deleted one take over its element', () => {
      const model = ecoreToUml(SHOP);
      const fresh: UMLClass = {
        id: 'Customer', name: 'Customer', originId: '',
        isAbstract: false, isInterface: false, attributes: [], operations: [], x: 0, y: 0,
      };
      const xml = umlToEcore({
        classes: [...model.classes.filter(cls => cls.name !== 'Customer'), fresh],
        relationships: model.relationships.filter(rel => (
          rel.sourceId !== classId(model, 'Customer') && rel.targetId !== classId(model, 'Customer')
        )),
      }, SHOP);

      expect(classElement(xml, 'Customer').children).toHaveLength(0);
      expect(xml).not.toContain('name="orders"');
    });
  });
});
