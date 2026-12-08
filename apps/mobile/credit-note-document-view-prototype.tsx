/** Documents d'avoir : numéro officiel attribué par le serveur, PDF partageable.
 * Disponible après synchronisation. Le document reste un PROJET tant que le serveur ne certifie
 * pas la validation du comptable : il ne doit alors pas être remis au client. */
import React,{useEffect,useRef,useState} from 'react';
import {Alert,StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import type {CreditNoteDocumentClient} from './credit-note-document-client';
import type {CreditNoteDocument} from './credit-note-document';
type DocumentEvent={operationId:string;clientName:string;invoiceTotal:number;pending:boolean;owned:boolean};
const money=(value:number)=>{const n=BigInt(value),v=n<0n?-n:n;return `${n<0n?'-':''}${v/1000n},${String(v%1000n).padStart(3,'0')} DT`;};
export function CreditNoteDocumentCardPrototype({events,client,share,disabled}:{events:DocumentEvent[];client:CreditNoteDocumentClient;share:(doc:CreditNoteDocument)=>Promise<void>;disabled:boolean}){
 const eligible=events.filter(e=>e.owned);
 const [working,setWorking]=useState<string|null>(null),[message,setMessage]=useState(''),mounted=useRef(true),busy=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 if(!eligible.length)return null;
 const send=async(doc:CreditNoteDocument)=>{
  try{await share(doc);}catch(e){if(mounted.current)setMessage(e instanceof Error?e.message:'Partage impossible.');}
 };
 const open=async(event:DocumentEvent)=>{
  if(busy.current)return;busy.current=true;setWorking(event.operationId);setMessage('');
  try{
   const doc=await client.fetch(event.operationId);
   if(!mounted.current)return;
   if(doc.validated)await send(doc);
   else Alert.alert(`Avoir ${doc.number} : projet non validé`,'Ce document n’est pas encore validé par le comptable (numérotation, mentions, TVA, timbre). Ne le remettez pas au client. Le générer quand même pour le vérifier ?',[{text:'Annuler',style:'cancel'},{text:'Générer le projet',onPress:()=>void send(doc)}]);
  }catch(e){if(mounted.current)setMessage(e instanceof Error?e.message:'Document indisponible.');}
  finally{busy.current=false;if(mounted.current)setWorking(null);}
 };
 return <View style={styles.card}>
  <Text style={styles.heading}>Documents d’avoir</Text>
  <Text style={styles.notice}>Le numéro officiel est attribué par le serveur à la première demande du document. Il faut d’abord synchroniser l’avoir. Tant que le comptable n’a pas validé le document, il est généré comme projet.</Text>
  {message!==''&&<Text style={styles.warning}>{message}</Text>}
  {eligible.map(event=><View key={event.operationId} style={styles.row}>
   <Text style={styles.name}>{event.clientName} · {money(event.invoiceTotal)}</Text>
   {event.pending?<Text style={styles.warning}>Synchronisez d’abord cet avoir.</Text>
    :<TouchableOpacity accessibilityRole="button" disabled={disabled||working!==null} onPress={()=>void open(event)}><Text style={styles.link}>{working===event.operationId?'Préparation…':'Document PDF'}</Text></TouchableOpacity>}
  </View>)}
 </View>;
}
const styles=StyleSheet.create({card:{backgroundColor:'#fff',borderRadius:12,padding:16,gap:8},heading:{fontSize:16,fontWeight:'700',color:'#173c32'},notice:{backgroundColor:'#fff4de',padding:10,borderRadius:8,color:'#5b4a1e'},warning:{color:'#8a2d1f',fontWeight:'600'},
 row:{gap:6,borderTopWidth:1,borderTopColor:'#e4ebe8',paddingTop:8},name:{fontWeight:'600'},link:{color:'#0f6b4a',fontWeight:'700',paddingVertical:6}});
