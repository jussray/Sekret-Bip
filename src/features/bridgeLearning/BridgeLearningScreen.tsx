import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import type { BridgeLearningSession } from './types';
import { acceptBridgeLearningSession, listBridgeLearningSessions, revokeBridgeLearningSession, teachBridgeLearning } from '@/services/bridgeLearningService';

export function BridgeLearningScreen({ side }: { side: 'teen' | 'parent' }) {
  const [sessions,setSessions]=useState<BridgeLearningSession[]>([]);
  const [loading,setLoading]=useState(true);
  const [message,setMessage]=useState<string|null>(null);
  const [question,setQuestion]=useState('');
  const [selected,setSelected]=useState<string|null>(null);
  const [answer,setAnswer]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const teach=async(id:string)=>{
    if(busy||!question.trim())return;
    setBusy(true);setAnswer(null);
    try {
      const result=await teachBridgeLearning({sessionId:id,message:question},'internal');
      setAnswer(result.ok?result.value.reply:result.message);
    } finally {setBusy(false);}
  };
  const load=useCallback(async()=>{
    setLoading(true); setMessage(null);
    const result=await listBridgeLearningSessions('internal');
    if(result.ok) setSessions(result.value);
    else setMessage(result.message);
    setLoading(false);
  },[]);
  useEffect(()=>{void load()},[load]);
  const accept=async(session:BridgeLearningSession)=>{
    const isRecipient=(session.initiatedBy==='teen'&&side==='parent')||(session.initiatedBy==='parent'&&side==='teen');
    if(session.state!=='invited'||!isRecipient) return;
    const result=await acceptBridgeLearningSession(session.id,'internal');
    setMessage(result.ok&&result.value.accepted ? 'Shared learning session accepted.' : result.ok ? 'This invitation is no longer available.' : result.message);
    if(result.ok&&result.value.accepted) await load();
  };
  const revoke=async(id:string)=>{
    if(side!=='teen') return;
    setSelected(null);setAnswer(null);setQuestion('');
    const result=await revokeBridgeLearningSession(id,'internal');
    setMessage(result.ok ? 'Shared learning session ended.' : result.message);
    if(result.ok) await load();
  };
  return <ScrollView contentContainerStyle={styles.root}>
    <Text style={styles.eyebrow}>LEARNING BRIDGE · INTERNAL</Text>
    <Text style={styles.title}>Learn together without opening private study.</Text>
    <Text style={styles.body}>Only content created inside a shared Learning Bridge session belongs here. Private Study Buddy history, journals, companion chats and unshared uploads stay private.</Text>
    {loading ? <ActivityIndicator color="#c4b5fd"/> : null}
    {message ? <Text style={styles.message}>{message}</Text> : null}
    {!loading && sessions.length===0 ? <Text style={styles.empty}>No shared learning sessions yet.</Text> : null}
    {sessions.map(session=><View key={session.id} style={styles.card}>
      <Text style={styles.subject}>{session.subject}</Text>
      <Text style={styles.topic}>{session.topic}</Text>
      <Text style={styles.meta}>{session.state.replaceAll('_',' ')} · started by {session.initiatedBy}</Text>
      {session.state==='invited' && ((session.initiatedBy==='teen'&&side==='parent')||(session.initiatedBy==='parent'&&side==='teen')) ?
        <Pressable accessibilityRole="button" onPress={()=>void accept(session)} style={styles.accept}><Text style={styles.acceptText}>Accept shared session</Text></Pressable> : null}
      {['working_together','teen_stumped','parent_stumped','both_stumped','sekret_teaching','trying_again','teach_back'].includes(session.state) ?
        <Pressable accessibilityRole="button" disabled={busy} onPress={()=>{setSelected(session.id);setQuestion('');setAnswer(null);}} style={styles.accept}><Text style={styles.acceptText}>Ask the tutor</Text></Pressable> : null}
      {selected===session.id && ['working_together','teen_stumped','parent_stumped','both_stumped','sekret_teaching','trying_again','teach_back'].includes(session.state) ? <View>
        <TextInput accessibilityLabel="Learning question" value={question} onChangeText={setQuestion} maxLength={2000} multiline editable={!busy} style={styles.input} placeholder="Ask about this shared topic" placeholderTextColor="#94a3b8"/>
        <Pressable accessibilityRole="button" disabled={busy||!question.trim()} onPress={()=>void teach(session.id)} style={styles.accept}><Text style={styles.acceptText}>{busy?'Preparing explanation…':'Explain'}</Text></Pressable>
        {answer ? <Text accessibilityLiveRegion="polite" style={styles.body}>{answer}</Text> : null}
      </View>:null}
      {side==='teen' && !['revoked','expired','completed'].includes(session.state) ?
        <Pressable accessibilityRole="button" onPress={()=>void revoke(session.id)} style={styles.stop}><Text style={styles.stopText}>End shared session</Text></Pressable> : null}
    </View>)}
  </ScrollView>;
}
const styles=StyleSheet.create({
 input:{color:'#fff',borderWidth:1,borderColor:'#94a3b8',borderRadius:12,padding:12,minHeight:70},
 root:{flexGrow:1,backgroundColor:'#0d0820',padding:24,paddingTop:56,gap:14},
 eyebrow:{color:'#c4b5fd',fontSize:12,fontWeight:'900',letterSpacing:1.3},
 title:{color:'#fff',fontSize:28,fontWeight:'900',lineHeight:34},
 body:{color:'#cbd5e1',fontSize:15,lineHeight:22},
 message:{color:'#fde68a',fontSize:14},
 empty:{color:'#94a3b8',fontSize:15,paddingVertical:20},
 card:{backgroundColor:'#17112d',borderRadius:20,padding:18,gap:7,borderWidth:1,borderColor:'#312e55'},
 subject:{color:'#fff',fontSize:18,fontWeight:'800'},topic:{color:'#ddd6fe',fontSize:15},
 meta:{color:'#94a3b8',fontSize:12,textTransform:'capitalize'},
 accept:{marginTop:8,alignSelf:'flex-start',borderRadius:14,backgroundColor:'#ddd6fe',paddingHorizontal:14,paddingVertical:10},
 acceptText:{color:'#17112d',fontWeight:'900'},
 stop:{marginTop:8,alignSelf:'flex-start',borderRadius:14,borderWidth:1,borderColor:'#fca5a5',paddingHorizontal:14,paddingVertical:10},
 stopText:{color:'#fecaca',fontWeight:'800'}
});
