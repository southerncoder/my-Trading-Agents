import { describe, expect, it } from 'vitest';
import { searchName, sourcesFor } from '../../src/regulatory/routing';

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
