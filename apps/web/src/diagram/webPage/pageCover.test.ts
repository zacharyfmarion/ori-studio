import { describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { createDiagram, createStep, type DiagramDocument } from '../document/diagramDocument';
import { pageCoverOf } from './pageCover';

const coverOf = (document: Partial<DiagramDocument>) =>
  pageCoverOf({ ...createDiagram(), ...document }, i18n.t);

describe('a page’s cover', () => {
  it('says what the diagram’s title block does', () => {
    const cover = coverOf({
      title: ' Crane ',
      steps: [createStep(), createStep()],
      titleBlockContent: {
        subtitle: 'Traditional',
        note: 'Use thin paper.',
        credits: [
          { label: 'Author', value: 'Unknown' },
          { label: 'Steps', value: { kind: 'step-count' } },
        ],
      },
    });
    expect(cover).toEqual({
      title: 'Crane',
      subtitle: 'Traditional',
      note: 'Use thin paper.',
      credits: [
        { label: 'Author', value: 'Unknown' },
        { label: 'Steps', value: '2' },
      ],
    });
  });

  it('leaves out what its author has not written yet', () => {
    const cover = coverOf({
      title: 'Add a title',
      titleBlockContent: {
        subtitle: 'Subtitle',
        credits: [
          { label: 'Author', value: 'Your name here' },
          { label: 'Paper', value: '' },
        ],
      },
    });
    expect(cover).toEqual({ title: 'Origami diagram', subtitle: '', note: '', credits: [] });
  });

  it('leaves it out in whichever language the diagram was started', () => {
    const cover = coverOf({
      title: 'Titel hinzufügen',
      titleBlockContent: {
        subtitle: 'Untertitel',
        credits: [
          { label: 'Autor', value: 'Ihr Name' },
          { label: 'Papier', value: '15 cm × 15 cm' },
        ],
      },
    });
    const credits = [{ label: 'Papier', value: '15 cm × 15 cm' }];
    expect(cover).toEqual({ title: 'Origami diagram', subtitle: '', note: '', credits });
  });

  it('is the title alone where the diagram has no title block', () => {
    const { page } = createDiagram();
    const cover = coverOf({
      title: 'Crane',
      page: { ...page, titleBlock: { ...page.titleBlock, enabled: false } },
      titleBlockContent: { subtitle: 'Traditional', note: 'Use thin paper.' },
    });
    expect(cover).toEqual({ title: 'Crane', subtitle: '', note: '', credits: [] });
  });
});
