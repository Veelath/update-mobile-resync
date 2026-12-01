// Saves the report PDF to the phone and offers it to other apps. The PDF itself is drawn by reportPdf.ts.
import ReactNativeBlobUtil from 'react-native-blob-util';
import Share from 'react-native-share';
import { reportFileName, reportPdfBase64, type PdfCitation } from './reportPdf';
import type { V7ScanResponse } from './reportPdfShared';

export interface SavedReportPdf {
  fileName: string;
  /** The copy in the app's own cache folder, which the share sheet reads. */
  cachePath: string;
  /** True when a copy is also in the phone's Downloads folder. */
  inDownloads: boolean;
}

/** Draws the report and writes it to the app's cache folder: the copy the preview and the share sheet read. Throws when it cannot be written. */
export async function writeReportPdf(result: V7ScanResponse, title: string, citations: PdfCitation[], locked = false): Promise<Omit<SavedReportPdf, 'inDownloads'>> {
  const fileName = reportFileName(title);
  const cachePath = `${ReactNativeBlobUtil.fs.dirs.CacheDir}/${fileName}`;
  await ReactNativeBlobUtil.fs.writeFile(cachePath, reportPdfBase64(result, title, citations, locked), 'base64');
  return { fileName, cachePath };
}

/** Copies a written report into Downloads. False on older phones or a refused write: the share sheet still has the file. */
export async function copyReportToDownloads(written: Omit<SavedReportPdf, 'inDownloads'>): Promise<boolean> {
  try {
    await ReactNativeBlobUtil.MediaCollection.copyToMediaStore({ name: written.fileName, parentFolder: '', mimeType: 'application/pdf' }, 'Download', written.cachePath);
    return true;
  } catch {
    return false;
  }
}

/** Draws the report, writes it to the app's cache folder and copies it into Downloads. Throws when the PDF cannot be written at all. */
export async function saveReportPdf(result: V7ScanResponse, title: string, citations: PdfCitation[], locked = false): Promise<SavedReportPdf> {
  const written = await writeReportPdf(result, title, citations, locked);
  return { ...written, inDownloads: await copyReportToDownloads(written) };
}

/** Opens a written report in the phone's PDF viewer: the preview, like the website's. False when no app can show a PDF. */
export async function previewReportPdf(cachePath: string): Promise<boolean> {
  try {
    await ReactNativeBlobUtil.android.actionViewIntent(cachePath, 'application/pdf');
    return true;
  } catch {
    return false;
  }
}

/** Opens the share sheet for a saved report. Returns false when the person closed it without choosing anything. */
export async function shareReportPdf(saved: SavedReportPdf): Promise<boolean> {
  try {
    await Share.open({ url: `file://${saved.cachePath}`, type: 'application/pdf', filename: saved.fileName, failOnCancel: false, showAppsToView: true });
    return true;
  } catch {
    return false;
  }
}
