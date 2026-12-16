/** Confirmation de la remise effective d'un remboursement d'avoir. Choisir « remboursement »
 * dans un avoir ne prouve pas que l'argent a été remis : cette confirmation, unique et
 * définitive, le prouve. Elle ne modifie ni les soldes, ni le journal, ni la clôture. */
import React,{useEffect,useRef,useState} from 'react';
import {Alert,StyleSheet,Text,TextInput,TouchableOpacity,View} from 'react-native';
import {randomUUID} from 'expo-crypto';
import {tunisDay} from './journal';
import {PROOF_KINDS,prepareHandoverInput,type ProofKind,type RefundHandoverClient,type StoredHandover} from './credit-refund-handover-client';
type HandoverEvent={operationId:string;clientName:string;refund:number;pending:boolean;owned:boolean};
const money=(value:number)=>{const n=BigInt(value),v=n<0n?-n:n;return `${n<0n?'-':''}${v/1000n},${String(v%1000n).padStart(3,'0')} DT`;};
const label=(kind:ProofKind)=>PROOF_KINDS.find(k=>k.id===kind)?.label??kind;
export function CreditRefundHandoverCardPrototype({events,client,disabled}:{events:HandoverEvent[];client:RefundHandoverClient;disabled:boolean}){
 const eligible=events.filter(e=>e.refund>0&&e.owned),key=eligible.map(e=>e.operationId).join(',');
 const [confirmed,setConfirmed]=useState<Map<string,StoredHandover>|null>(null),[loadError,setLoadError]=useState('');
 const [open,setOpen]=useState<string|null>(null),[kind,setKind]=useState<ProofKind|null>(null),[reference,setReference]=useState(''),[requestId,setRequestId]=useState('');
 const [working,setWorking]=useState(false),[message,setMessage]=useState('');
 const mounted=useRef(true),busy=useRef(false);
 useEffect(()=>{mounted.current=true;return()=>{mounted.current=false;};},[]);
 useEffect(()=>{
  setConfirmed(null);setLoadError('');setOpen(null);
  if(!key)return;
  let current=true;
  client.list().then(list=>{if(current&&mounted.current)setConfirmed(list);}).catch(e=>{if(current&&mounted.current)setLoadError(e instanceof Error?e.message:'Remises indisponibles.');});
  return()=>{current=false;};
 },[client,key]);
 if(!eligible.length)return null;
 const openForm=(id:string)=>{if(busy.current)return;setOpen(id);setKind(null);setReference('');setRequestId(randomUUID());setMessage('');};
 const send=async(event:HandoverEvent)=>{
  if(busy.current)return;
  let input;
  try{input=prepareHandoverInput({operationId:event.operationId,refund:event.refund},{proofKind:kind,proofReference:reference},requestId,new Date());}
  catch(e){setMessage(e instanceof Error?e.message:'Confirmation impossible.');return;}
  busy.current=true;setWorking(true);setMessage('');
  try{
   await client.confirm(input);
   const list=await client.list();
   if(mounted.current){setConfirmed(list);setOpen(null);}
  }catch(e){if(mounted.current)setMessage(e instanceof Error?e.message:'Confirmation impossible.');}
  finally{busy.current=false;if(mounted.current)setWorking(false);}
 };
 const ask=(event:HandoverEvent)=>{
  if(busy.current)return;
  try{prepareHandoverInput({operationId:event.operationId,refund:event.refund},{proofKind:kind,proofReference:reference},requestId,new Date());}
  catch(e){setMessage(e instanceof Error?e.message:'Confirmation impossible.');return;}
  Alert.alert('Confirmer la remise ?',`Vous confirmez avoir remis ${money(event.refund)} à ${event.clientName}. Cette confirmation est définitive et ne peut plus être modifiée.`,[{text:'Annuler',style:'cancel'},{text:'Confirmer',onPress:()=>void send(event)}]);
 };
 return <View style={styles.card}>
  <Text style={styles.heading}>Remises de remboursement</Text>
  <Text style={styles.notice}>Choisir « remboursement » ne prouve pas que l’argent a été remis. Confirmez ici seulement quand le client a réellement reçu la somme. La confirmation est définitive.</Text>
  {loadError!==''&&<Text style={styles.warning}>{loadError}</Text>}
  {eligible.map(event=>{
   const done=confirmed?.get(event.operationId),isOpen=open===event.operationId&&!done;
   return <View key={event.operationId} style={styles.row}>
    <Text style={styles.name}>{event.clientName} · {money(event.refund)}</Text>
    {done?<Text style={styles.ok}>Remise confirmée le {tunisDay(new Date(done.handedAt))} · {label(done.proofKind)} · {done.proofReference}</Text>
     :event.pending?<Text style={styles.warning}>Synchronisez d’abord cet avoir avant de confirmer la remise.</Text>
     :confirmed===null&&loadError===''?<Text style={styles.notice}>Vérification en cours…</Text>
     :confirmed===null?null
     :!isOpen?<TouchableOpacity accessibilityRole="button" disabled={disabled||working} onPress={()=>openForm(event.operationId)}><Text style={styles.link}>Confirmer la remise</Text></TouchableOpacity>
     :<View style={styles.form}>
       <Text>Montant remis : {money(event.refund)} (montant de l’avoir)</Text>
       <Text style={styles.heading}>Justificatif</Text>
       <View style={styles.chips}>{PROOF_KINDS.map(k=><TouchableOpacity key={k.id} accessibilityRole="button" accessibilityState={{selected:kind===k.id}} disabled={working} onPress={()=>setKind(k.id)} style={[styles.chip,kind===k.id&&styles.chipOn]}><Text style={kind===k.id?styles.chipTextOn:undefined}>{k.label}</Text></TouchableOpacity>)}</View>
       <TextInput style={styles.input} value={reference} onChangeText={setReference} editable={!working} maxLength={200} placeholder="Référence (n° du reçu, nom du signataire…)" accessibilityLabel="Référence du justificatif"/>
       {message!==''&&<Text style={styles.warning}>{message}</Text>}
       <View style={styles.actions}>
        <TouchableOpacity accessibilityRole="button" disabled={working||disabled} onPress={()=>ask(event)}><Text style={styles.link}>{working?'Envoi…':'Confirmer la remise'}</Text></TouchableOpacity>
        <TouchableOpacity accessibilityRole="button" disabled={working} onPress={()=>{setOpen(null);setMessage('');}}><Text style={styles.link}>Annuler</Text></TouchableOpacity>
       </View>
      </View>}
   </View>;
  })}
 </View>;
}
const styles=StyleSheet.create({card:{backgroundColor:'#fff',borderRadius:12,padding:16,gap:8},heading:{fontSize:16,fontWeight:'700',color:'#173c32'},notice:{backgroundColor:'#fff4de',padding:10,borderRadius:8,color:'#5b4a1e'},warning:{color:'#8a2d1f',fontWeight:'600'},ok:{color:'#1d6b43',fontWeight:'600'},
 row:{gap:6,borderTopWidth:1,borderTopColor:'#e4ebe8',paddingTop:8},name:{fontWeight:'600'},link:{color:'#0f6b4a',fontWeight:'700',paddingVertical:6},form:{gap:8},chips:{flexDirection:'row',flexWrap:'wrap',gap:8},
 chip:{borderWidth:1,borderColor:'#9db8ae',borderRadius:16,paddingVertical:6,paddingHorizontal:12},chipOn:{backgroundColor:'#0f6b4a',borderColor:'#0f6b4a'},chipTextOn:{color:'#fff',fontWeight:'700'},
 input:{borderWidth:1,borderColor:'#9db8ae',borderRadius:8,padding:10,backgroundColor:'#fff'},actions:{flexDirection:'row',gap:20}});
