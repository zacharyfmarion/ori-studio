import { expect, it, vi } from 'vitest';

const init = vi.hoisted(() => vi.fn());
vi.mock('../generated/oristudio-cp-wasm/oristudio_cp_wasm', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  default: init,
  cp_operation_descriptors: () => [],
}));

it('says its kernel could not be fetched, not that it crashed, and fetches it again', async () => {
  const { oristudioCpWorkerApi } = await import('./oristudioCpWorkerApi');
  init.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await expect(oristudioCpWorkerApi.operationDescriptors()).rejects.toEqual({
    code: 'worker_oristudio_cp',
    message: 'Failed to fetch',
  });
  init.mockResolvedValue(undefined);
  await expect(oristudioCpWorkerApi.operationDescriptors()).resolves.toEqual([]);
  await oristudioCpWorkerApi.operationDescriptors();
  expect(init).toHaveBeenCalledTimes(2);
});
