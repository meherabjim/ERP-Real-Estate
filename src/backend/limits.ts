/** The largest file allowed, in bytes. Soil reports are often long scanned PDFs. The database checks this again. */
export const maxFile = (path: string) => (path.startsWith('soil_report/') ? 25 : 5) * 1024 * 1024;
