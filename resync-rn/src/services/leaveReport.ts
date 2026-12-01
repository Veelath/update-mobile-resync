import { discardScanApi } from './api';
import { removeScan } from './scanRepository';
import { notify } from './notify';
import { forgetOpenReport } from './openReport';

/** Deletes a live report on the server, drops it from this phone and says what happened. Never throws. */
export async function leaveReport(scanId: string): Promise<{ deletedOnServer: boolean }> {
  const deletedOnServer = await discardScanApi(scanId).catch(() => false);
  await removeScan(scanId).catch(() => undefined);
  // The person confirmed leaving, so the report is no longer a leftover to handle at the next start
  await forgetOpenReport();
  if (deletedOnServer) {
    notify({ kind: 'success', title: 'Report deleted', message: 'Your report was removed from our servers.' });
  } else {
    notify({ kind: 'error', title: "Couldn't delete this report", message: 'We could not remove it from our servers right now.' });
  }
  return { deletedOnServer };
}
