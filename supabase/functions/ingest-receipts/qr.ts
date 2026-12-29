import jsQR from 'npm:jsqr@1.4.0';
import { decode as decodeJpeg } from 'npm:jpeg-js@0.4.4';
import { PNG } from 'npm:pngjs@7.0.0';
import { parseUaeVatQr } from './core.ts';

export type QrEvidence = { raw: string; uae_vat: ReturnType<typeof parseUaeVatQr> | null };

export async function decodeReceiptQr(bytes: Uint8Array | null, mime: string, maxPixels=Infinity): Promise<QrEvidence | null> {
  if (!bytes || !['image/jpeg', 'image/png'].includes(mime)) return null;
  try {
    if(Number.isFinite(maxPixels)&&mime==='image/jpeg'){
      let offset=2,width=0,height=0;
      while(offset+8<bytes.length){
        if(bytes[offset]!==255)break;const marker=bytes[offset+1];
        if(marker===255){offset++;continue;}
        const length=(bytes[offset+2]<<8)|bytes[offset+3];if(length<2)break;
        if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker)){height=(bytes[offset+5]<<8)|bytes[offset+6];width=(bytes[offset+7]<<8)|bytes[offset+8];break;}
        offset+=length+2;
      }
      if(!width||!height||width*height>maxPixels)return null;
    }
    const image = mime === 'image/jpeg'
      ? decodeJpeg(bytes, { useTArray: true })
      : PNG.sync.read(bytes);
    const code = jsQR(new Uint8ClampedArray(image.data), image.width, image.height, { inversionAttempts: 'attemptBoth' });
    if (!code?.data?.trim()) return null;
    return { raw: code.data.trim().slice(0, 4096), uae_vat: parseUaeVatQr(code.data.trim()) };
  } catch {
    return null;
  }
}
