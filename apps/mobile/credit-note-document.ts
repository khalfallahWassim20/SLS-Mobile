/** Document d'avoir côté téléphone : la validation et la mise en page viennent du domaine partagé ;
 * ce fichier ajoute le partage du PDF. Le document reste un PROJET tant que le serveur ne certifie pas
 * la validation du comptable. */
import {parseCreditNoteDocument,creditNoteDocumentHtml,escapeHtml,type CreditNoteDocument} from '@sls/domain';
export {parseCreditNoteDocument,creditNoteDocumentHtml,escapeHtml};
export type {CreditNoteDocument};
type IO={cacheDirectory:string|null;available:()=>Promise<boolean>;write:(uri:string,data:string,encoding:'base64')=>Promise<void>;print:(html:string)=>Promise<{base64?:string}>;share:(uri:string,options:{mimeType:string;dialogTitle:string;UTI:string})=>Promise<void>;now:()=>number};
/** Le document est entièrement validé avant de créer ou partager un fichier. */
export async function shareCreditNoteDocument(doc:CreditNoteDocument,io:IO):Promise<string>{
 const html=creditNoteDocumentHtml(parseCreditNoteDocument(doc));
 if(!await io.available())throw Error('Le partage de fichiers n’est pas disponible sur cet appareil.');
 if(!io.cacheDirectory)throw Error('Stockage temporaire indisponible.');
 const stamp=io.now();if(!Number.isSafeInteger(stamp)||stamp<0)throw Error('Date d’export invalide.');
 const result=await io.print(html);if(!result.base64)throw Error('Le fichier PDF généré est vide ou indisponible.');
 const uri=`${io.cacheDirectory}${doc.number}-${stamp}.pdf`;
 await io.write(uri,result.base64,'base64');
 await io.share(uri,{mimeType:'application/pdf',dialogTitle:`Avoir ${doc.number}`,UTI:'com.adobe.pdf'});
 return uri;
}
