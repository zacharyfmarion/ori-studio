import type { TFunction } from 'i18next';
import { toast, type ExternalToast } from 'sonner';
import { formatUnknownError, humanizeError } from './toastMessages';

/** What tells one error from another. */
export function errorKey(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error && 'message' in error) {
    const envelope = error as { code: unknown; message: unknown };
    return `${String(envelope.code)}:${String(envelope.message)}`;
  }
  return formatUnknownError(error);
}

/**
 * Say that something went wrong. The same error said again replaces the first.
 * `position` is for a screen whose buttons are where toasts go. Answers the
 * toast's id, to dismiss it by.
 */
export function showErrorToast(
  error: unknown,
  t: TFunction,
  position?: ExternalToast['position']
): string | number {
  return toast.error(t('toasts:global.error', 'Ori Studio error'), {
    id: `treemaker-error-${errorKey(error)}`,
    description: humanizeError(error, t),
    duration: 8000,
    position,
  });
}
