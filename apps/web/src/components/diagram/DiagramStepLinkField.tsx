import { useId, type MouseEvent } from 'react';
import {
  autoUpdate,
  flip,
  FloatingPortal,
  offset,
  shift,
  size,
  useDismiss,
  useFloating,
  useInteractions,
  useMergeRefs,
} from '@floating-ui/react';
import { Hash } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { StepLinkField } from '../../diagram/stepLinks/useStepLinkField';
import { TextFieldBox, type TextFieldLook } from '../ui/fieldRows';
import { DiagramStepLinkList, stepLinkOptionId } from './DiagramStepLinkList';
import styles from './DiagramStepLinkField.module.css';

/** A press that leaves the focus, and the caret, in the field. */
const keepFocus = (event: MouseEvent) => event.preventDefault();

interface OnScreen {
  getBoundingClientRect: () => { top: number };
}

/** How far over the top of `field` its button starts, on the line above it: none for a field with no button. */
const buttonOver = (button: OnScreen | null, field: OnScreen): number =>
  button ? Math.max(0, field.getBoundingClientRect().top - button.getBoundingClientRect().top) : 0;

/**
 * A field whose step numbers follow their steps (`useStepLinkField`): the
 * linked ones tinted, the list of steps over the field while it is open, and a
 * line under it when a step one named was deleted.
 */
export function DiagramStepLinkField({
  link,
  fieldRef,
  ...look
}: TextFieldLook & { link: StepLinkField; lines: 'wrap' | 'many' }) {
  const { t } = useTranslation();
  const listId = useId();
  const brokenId = useId();
  const { list } = link;
  const {
    refs: { setReference, setFloating },
    floatingStyles,
    context,
  } = useFloating<HTMLTextAreaElement>({
    open: list !== null,
    onOpenChange: (open) => {
      if (!open) list?.close();
    },
    placement: 'bottom-start',
    strategy: 'fixed',
    middleware: [
      // Over the field, the list is over its button too: a second press there is the button's, not Unlink's.
      offset(({ placement, elements }) =>
        placement === 'bottom-start' ? 4 : 4 + buttonOver(link.button.current, elements.reference)
      ),
      flip({ padding: 8 }),
      shift({ padding: 8 }),
      size({
        padding: 8,
        apply: ({ rects, elements, availableHeight }) => {
          elements.floating.style.width = `${rects.reference.width}px`;
          elements.floating.style.maxHeight = `${availableHeight}px`;
        },
      }),
    ],
    whileElementsMounted: autoUpdate,
  });
  const dismiss = useDismiss(context, {
    // The field takes Escape itself; the button closes the list with its own click.
    escapeKey: false,
    outsidePress: (event) => !link.button.current?.contains(event.target as Node | null),
  });
  const { getFloatingProps } = useInteractions([dismiss]);
  const setField = useMergeRefs<HTMLTextAreaElement>([link.field, fieldRef, setReference]);
  return (
    <>
      <TextFieldBox
        {...look}
        value={link.value}
        marks={link.marks}
        fieldRef={setField ?? undefined}
        describedBy={link.broken ? brokenId : undefined}
        list={
          list
            ? {
                id: listId,
                activeId: list.over === null ? undefined : stepLinkOptionId(listId, list.over),
              }
            : undefined
        }
        onFocus={link.onFocus}
        onBlur={link.onBlur}
        onChange={link.onChange}
        onPress={link.onPress}
        onKey={link.onKey}
      />
      {link.broken && (
        <span id={brokenId} className={styles.broken} data-step-link-broken="">
          {t(
            'panels:diagram.stepLink.broken',
            'The linked step was deleted. Choose another, or type over it.'
          )}
        </span>
      )}
      {list && (
        <FloatingPortal>
          <div
            ref={setFloating}
            className={styles.list}
            style={floatingStyles}
            data-shortcut-barrier=""
            data-step-link-list=""
            {...getFloatingProps({ onMouseDown: keepFocus })}
          >
            <DiagramStepLinkList id={listId} list={list} />
          </div>
        </FloatingPortal>
      )}
    </>
  );
}

/** The button over a field that puts a step's number in it, or changes the one the caret is at. */
export function DiagramStepLinkButton({
  link,
  disabled = false,
}: {
  link: StepLinkField;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const { button, open, alone, openFromButton } = link;
  return (
    <button
      ref={button}
      type="button"
      className={styles.button}
      title={t('panels:diagram.stepLink.hint', 'Link to a step (#)')}
      aria-expanded={open}
      aria-haspopup="listbox"
      disabled={disabled || alone}
      onMouseDown={keepFocus}
      onClick={openFromButton}
    >
      <Hash size={12} aria-hidden="true" />
      {t('panels:diagram.stepLink.button', 'Step number')}
    </button>
  );
}
