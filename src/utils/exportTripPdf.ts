// Compatibility entry point uses the same canonical report as Trip details.
import {downloadTripPdf} from './tripPdf';
export async function exportTripPdf(workspaceId:string,tripId:string) {
 await downloadTripPdf({workspaceId,tripId,trip:null,rows:[]});
}
