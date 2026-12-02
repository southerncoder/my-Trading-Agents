import { describe, expect, it } from 'vitest';
import { searchName, sourcesFor, vehicleMakes } from '../../src/regulatory/routing';

describe('sourcesFor', () => {
  it('sends drug makers to openFDA drugs and device makers to devices', () => {
    expect(sourcesFor('2834')).toEqual(['fda-drug']);
    expect(sourcesFor('3841')).toEqual(['fda-device']);
    expect(sourcesFor('2836')).toEqual(['fda-drug']);
  });

  it('sends food makers to openFDA food and banks and lenders to CFPB', () => {
    expect(sourcesFor('2060')).toEqual(['fda-food']);
    expect(sourcesFor('6022')).toEqual(['cfpb']);
    expect(sourcesFor('6141')).toEqual(['cfpb']);
  });

  it('sends motor vehicle makers to NHTSA', () => {
    expect(sourcesFor('3711')).toEqual(['nhtsa']);
  });

  it('has nothing for an industry no source covers, or an unknown code', () => {
    expect(sourcesFor('7372')).toEqual([]);
    expect(sourcesFor(undefined)).toEqual([]);
    expect(sourcesFor('abc')).toEqual([]);
  });
});

describe('searchName', () => {
  it('drops legal suffixes and punctuation so the name matches how agencies record it', () => {
    expect(searchName('PFIZER INC')).toBe('pfizer');
    expect(searchName('Johnson & Johnson')).toBe('johnson johnson');
    expect(searchName('JPMORGAN CHASE & CO')).toBe('jpmorgan chase');
    expect(searchName('Abbott Laboratories')).toBe('abbott laboratories');
    expect(searchName('Kraft Heinz Co')).toBe('kraft heinz');
    expect(searchName('Alphabet Inc.')).toBe('alphabet');
  });
});

describe('vehicleMakes', () => {
  it('maps a carmaker to the brands NHTSA records recalls under', () => {
    expect(vehicleMakes('ford motor')).toEqual(['ford', 'lincoln']);
    expect(vehicleMakes('general motors')).toEqual(['chevrolet', 'gmc', 'buick', 'cadillac']);
    expect(vehicleMakes('tesla')).toEqual(['tesla']);
    expect(vehicleMakes('rivian automotive')).toEqual(['rivian']);
  });
  it('is empty for a company it has no brands for, rather than guessing', () => {
    expect(vehicleMakes('some truck body maker')).toEqual([]);
  });
});
describe('sourcesFor with a company name', () => {
  it('adds device recalls for drug-classified companies that also make devices', () => {
    expect(sourcesFor('2834', 'abbott laboratories')).toEqual(['fda-drug', 'fda-device']);
    expect(sourcesFor('2834', 'johnson johnson')).toEqual(['fda-drug', 'fda-device']);
  });
  it('changes nothing for other companies, or when no name is given', () => {
    expect(sourcesFor('2834', 'pfizer')).toEqual(['fda-drug']);
    expect(sourcesFor('2834')).toEqual(['fda-drug']);
  });
  it('does not duplicate a source the industry already gives', () => {
    expect(sourcesFor('3841', 'abbott laboratories')).toEqual(['fda-device']);
  });
});