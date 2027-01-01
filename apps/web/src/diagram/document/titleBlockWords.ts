import type { TitleBlockDefaultWords } from './diagramDocument';

/** A translation lookup: a key and its English default, as `i18n.t` and `useTranslation`'s `t` both take them. */
type Translate = (key: string, english: string) => string;

/**
 * The words a title block starts with, in the app's language (Zach,
 * 2026-10-15): the title, "Add a title", and the subtitle — the field's own
 * name, "Subtitle" — for the author to type over, and the credits Author,
 * Steps and Recommended paper with their values. One source for every place
 * that writes them — a new diagram's first edit and the block's toggle (the
 * workspace store) — and for the Page pane's title and title block rows,
 * which show them before a diagram exists.
 */
export function titleBlockDefaultWords(t: Translate): TitleBlockDefaultWords {
  return {
    title: t('panels:diagram.titleBlock.default.title', 'Add a title'),
    subtitle: t('panels:diagram.titleBlock.default.subtitle', 'Subtitle'),
    author: t('panels:diagram.titleBlock.default.author', 'Author'),
    authorName: t('panels:diagram.titleBlock.default.authorName', 'Your name here'),
    steps: t('panels:diagram.titleBlock.default.steps', 'Steps'),
    recommendedPaper: t('panels:diagram.titleBlock.default.recommendedPaper', 'Recommended paper'),
    paperSize: t('panels:diagram.titleBlock.default.paperSize', '15 cm × 15 cm'),
  };
}

/**
 * The words of those that stand there for an author to type over, in each
 * language that a diagram may have been started in: it keeps them, whatever the
 * app's language is later. One that is translated anew is added, not replaced.
 */
const TO_TYPE_OVER = {
  title: [
    'Add a title',
    'タイトルを追加',
    '添加标题',
    'Añade un título',
    'Ajoutez un titre',
    'Titel hinzufügen',
    'Adicione um título',
    'Добавьте название',
    '제목 추가',
  ],
  subtitle: [
    'Subtitle',
    'サブタイトル',
    '副标题',
    'Subtítulo',
    'Sous-titre',
    'Untertitel',
    'Подзаголовок',
    '부제목',
  ],
  authorName: [
    'Your name here',
    'お名前',
    '您的姓名',
    'Tu nombre aquí',
    'Votre nom ici',
    'Ihr Name',
    'Seu nome aqui',
    'Ваше имя',
    '이름을 입력하세요',
  ],
} as const satisfies Partial<Record<keyof TitleBlockDefaultWords, readonly string[]>>;

/** What an author wrote in a title block's field: nothing where the words it started with are still there. */
export function writtenWords(field: keyof typeof TO_TYPE_OVER, words: string): string {
  const isUnwritten = (TO_TYPE_OVER[field] as readonly string[]).includes(words);
  return isUnwritten ? '' : words.trim();
}
