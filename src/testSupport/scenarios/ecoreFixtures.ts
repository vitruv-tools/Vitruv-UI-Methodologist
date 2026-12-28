import type { MetamodelSource } from '../../utils/scenarioMetamodels';

const HEADER = '<?xml version="1.0" encoding="UTF-8"?>';
const NAMESPACES = 'xmi:version="2.0" xmlns:xmi="http://www.omg.org/XMI" '
  + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:ecore="http://www.eclipse.org/emf/2002/Ecore"';
const STRING = 'ecore:EDataType http://www.eclipse.org/emf/2002/Ecore#//EString';

/**
 * Persons: `Person` inherits `name` from `NamedElement`; `Address` sits in the subpackage
 * `contact` and names its supertype with `eGenericSuperTypes`.
 */
export const PERSONS_ECORE = `${HEADER}
<ecore:EPackage ${NAMESPACES} name="persons" nsURI="http://persons" nsPrefix="persons">
  <eClassifiers xsi:type="ecore:EClass" name="NamedElement" abstract="true">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="name" eType="${STRING}"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="PersonRegister">
    <eStructuralFeatures xsi:type="ecore:EReference" name="persons" upperBound="-1" eType="#//Person" containment="true"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Person" eSuperTypes="#//NamedElement">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="nicknames" upperBound="-1" eType="${STRING}"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="titles" upperBound="3" eType="${STRING}"/>
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="note" upperBound="-2" eType="${STRING}"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="spouse" eType="#//Person"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="addresses" upperBound="-1">
      <eGenericType eClassifier="#//contact/Address"/>
    </eStructuralFeatures>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EEnum" name="Gender"/>
  <eSubpackages name="contact" nsURI="http://persons/contact" nsPrefix="contact">
    <eClassifiers xsi:type="ecore:EClass" name="Address">
      <eGenericSuperTypes eClassifier="#//NamedElement"/>
      <eStructuralFeatures xsi:type="ecore:EAttribute" name="street" eType="${STRING}"/>
    </eClassifiers>
  </eSubpackages>
</ecore:EPackage>
`;

/** Families: `Member` inherits from `NamedElement` of persons, by file name; `Family` by nsURI. */
export const FAMILIES_ECORE = `${HEADER}
<ecore:EPackage ${NAMESPACES} name="families" nsURI="http://families" nsPrefix="families">
  <eClassifiers xsi:type="ecore:EClass" name="Member">
    <eSuperTypes href="persons.ecore#//NamedElement"/>
    <eStructuralFeatures xsi:type="ecore:EReference" name="family" eType="#//Family"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Family" eSuperTypes="http://persons#//NamedElement">
    <eStructuralFeatures xsi:type="ecore:EReference" name="members" upperBound="-1" eType="#//Member" containment="true"/>
  </eClassifiers>
</ecore:EPackage>
`;

/** `A` and `B` extend each other; `Bottom` reaches `Top` through `Left` and `Right`. */
export const SHAPES_ECORE = `${HEADER}
<ecore:EPackage ${NAMESPACES} name="shapes" nsURI="http://shapes" nsPrefix="shapes">
  <eClassifiers xsi:type="ecore:EClass" name="A" eSuperTypes="#//B">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="a" eType="${STRING}"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="B" eSuperTypes="#//A">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="b" eType="${STRING}"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Top">
    <eStructuralFeatures xsi:type="ecore:EAttribute" name="top" eType="${STRING}"/>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Left" eSuperTypes="#//Top"/>
  <eClassifiers xsi:type="ecore:EClass" name="Right">
    <eGenericSuperTypes>
      <eClassifier href="#//Top"/>
    </eGenericSuperTypes>
  </eClassifiers>
  <eClassifiers xsi:type="ecore:EClass" name="Bottom" eSuperTypes="#//Left #//Right"/>
</ecore:EPackage>
`;

export const PERSONS_SOURCE: MetamodelSource = {
  id: 'node-persons',
  fileName: 'persons.ecore',
  displayName: 'Persons',
  fileContent: PERSONS_ECORE,
};

export const FAMILIES_SOURCE: MetamodelSource = {
  id: 'node-families',
  fileName: 'families.ecore',
  displayName: 'Families',
  fileContent: FAMILIES_ECORE,
};

export const SHAPES_SOURCE: MetamodelSource = {
  id: 'node-shapes',
  fileName: 'shapes.ecore',
  displayName: 'Shapes',
  fileContent: SHAPES_ECORE,
};
