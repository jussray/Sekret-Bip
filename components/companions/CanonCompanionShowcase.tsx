import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Image, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions, type ImageSourcePropType } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { FRONT_DOOR_FAMILY, type FamilyMemberId, type FrontDoorFamilyMember } from '../../constants/frontDoorFamilyCanon';
import manifest from '../../assets/family-scene/actors.json';

const ACTORS: Record<FamilyMemberId, ImageSourcePropType> = {
  'dad': require('../../assets/generated/family-scene/dad.png'),
  'mom': require('../../assets/generated/family-scene/mom.png'),
  'sy': require('../../assets/generated/family-scene/sy.png'),
  'suhana': require('../../assets/generated/family-scene/suhana.png'),
  'night': require('../../assets/generated/family-scene/night.png'),
  'bip-jr-1': require('../../assets/generated/family-scene/bip-jr-1.png'),
  'bip-jr-2': require('../../assets/generated/family-scene/bip-jr-2.png'),
  'bip-jr-3': require('../../assets/generated/family-scene/bip-jr-3.png'),
  'bip-jr-4': require('../../assets/generated/family-scene/bip-jr-4.png'),
  'cloud': require('../../assets/generated/family-scene/cloud.png'),
};
const ART_RATIO = 885 / 941;
const ART_LABEL = 'Se’kret Bip family scene: Suhana centered, Sy and Night facing outward in shhh poses, Mom and Dad above, four Bip Jr children in front, and blue-white Cloud.';
type Props = { motionEnabled: boolean; onContinue: () => void };
const LAYER_ORDER: readonly FamilyMemberId[] = ['dad','mom','sy','night','suhana','bip-jr-1','bip-jr-2','bip-jr-3','bip-jr-4','cloud'];
// Each actor has its own non-overlapping, accessible face-centered control.
// The artwork can extend beyond the control; transparent pixels never intercept touches.
const TARGETS: Record<FamilyMemberId, readonly [number, number, number, number]> = {
  dad: [0.30, 0.015, 0.20, 0.245],
  mom: [0.50, 0.03, 0.24, 0.23],
  cloud: [0.75, 0.025, 0.20, 0.20],
  sy: [0.04, 0.28, 0.27, 0.30],
  suhana: [0.33, 0.28, 0.34, 0.30],
  night: [0.70, 0.28, 0.26, 0.30],
  'bip-jr-1': [0.02, 0.60, 0.23, 0.33],
  'bip-jr-2': [0.26, 0.60, 0.23, 0.33],
  'bip-jr-3': [0.51, 0.60, 0.23, 0.33],
  'bip-jr-4': [0.75, 0.60, 0.23, 0.33],
};
// Use established roles for younger children until their real names are recovered.
const displayName = (member: FrontDoorFamilyMember) => member.row === 'children' ? member.role : member.name;

export function CanonCompanionShowcase({ motionEnabled, onContinue }: Props) {
  const [selected, setSelected] = useState<FrontDoorFamilyMember | null>(null);
  const [focused, setFocused] = useState<FamilyMemberId | null>(null);
  const [failed, setFailed] = useState<FamilyMemberId[]>([]);
  // React Native Web Image includes load callbacks in its image-loading effect.
  // Preserve one handler per actor, and retain state identity when a successful
  // load does not clear a recorded error. Otherwise each of the ten onLoad
  // callbacks schedules another render and restarts every image request.
  const imageLoadHandlers = useMemo(() => Object.fromEntries(LAYER_ORDER.map(id => [id, {
    onError: () => setFailed(current => current.includes(id) ? current : [...current, id]),
    onLoad: () => setFailed(current => current.includes(id) ? current.filter(value => value !== id) : current),
  }])) as Record<FamilyMemberId, { onError: () => void; onLoad: () => void }>, [setFailed]);
  const { width, height } = useWindowDimensions();
  const compact = width < 520;
  // Keep the full, undistorted approved family scene within the welcome shell.
  // The separate action rail reserves room for Enter and existing-account access.
  // Short devices retain a scrollable scene rather than losing either action.
  const availableSceneHeight = Math.max(270, Math.min(height, 900) - 252);
  const stageWidth = Math.min(Math.max(width - (compact ? 2 : 48), 1), 880, Math.floor(availableSceneHeight / ART_RATIO));
  const stageHeight = Math.round(stageWidth * ART_RATIO);
  const drift = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    drift.stopAnimation();
    drift.setValue(0);
    if (!motionEnabled) return;
    const loop = Animated.loop(Animated.sequence([
      Animated.timing(drift, {toValue:1,duration:2600,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
      Animated.timing(drift, {toValue:0,duration:2600,easing:Easing.inOut(Easing.sin),useNativeDriver:true}),
    ]));
    loop.start();
    return () => loop.stop();
  }, [drift,motionEnabled]);
  const float = motionEnabled ? drift.interpolate({inputRange:[0,1],outputRange:[0,-5]}) : 0;
  const shimmer = motionEnabled ? drift.interpolate({inputRange:[0,1],outputRange:[.7,1]}) : 1;
  return (
    <View testID="canon-companion-showcase" style={styles.root}>
      <View style={styles.headingWrap}>
        <Text accessibilityRole="header" style={[styles.heading,compact && styles.headingCompact]}><Text style={styles.gold}>Your </Text>Se’kret Bip Family</Text>
        <Text style={styles.subheading}>A place for every voice, every story ✦</Text>
      </View>
      <View testID="family-composition" accessible={false} style={[styles.stage,{width:stageWidth,height:stageHeight}]}>
        <View testID="web-welcome-hero-teen" accessibilityRole="image" accessibilityLabel={ART_LABEL} accessible pointerEvents="none" style={[styles.artwork,{width:stageWidth,height:stageHeight}]}>
          <LinearGradient testID="family-world-background" colors={['#080B1A','#122B58','#24164B','#160C2A']} style={StyleSheet.absoluteFill}/>
          <LinearGradient colors={['#94E6FF','#357CC6','#182957']} style={[styles.moon,{left:stageWidth*.11,top:stageHeight*.06,width:stageWidth*.20,height:stageWidth*.20,borderRadius:stageWidth*.10}]}/>
          <Animated.View testID="family-world-stars" style={[styles.sky,{opacity:shimmer}]}>
            {[[.05,.11],[.26,.06],[.75,.07],[.91,.19],[.06,.44],[.92,.41]].map(([x,y],i)=><Text key={i} style={[styles.star,{left:stageWidth*x,top:stageHeight*y}]}>✦</Text>)}
          </Animated.View>
          <View style={[styles.orbit,{width:stageWidth*.98,height:stageHeight*.81,left:stageWidth*.01,top:stageHeight*.10,borderRadius:stageWidth*.50}]}/>
        </View>
        {LAYER_ORDER.map(id => {
          const member = FRONT_DOOR_FAMILY.find(item=>item.id===id)!;
          const [x,y,w,h] = manifest.actors[id].bounds;
          const [tx,ty,tw,th] = TARGETS[id];
          const dimensions = {left:tx*stageWidth,top:ty*stageHeight,width:tw*stageWidth,height:th*stageHeight};
          const artDimensions = {left:x/941*stageWidth-dimensions.left,top:y/885*stageHeight-dimensions.top,width:w/941*stageWidth,height:h/885*stageHeight};
          return (
            <Pressable key={id} testID={`family-member-${member.id}`} accessibilityRole="button"
              accessibilityLabel={member.row==='children'?`Meet ${member.role}`:`Meet ${member.name}, ${member.role}`}
              accessibilityState={{selected:selected?.id===id}}
              aria-pressed={selected?.id===id}
              onPress={() => setSelected(member)} onFocus={()=>setFocused(id)} onBlur={()=>setFocused(null)}
              style={[styles.actor,dimensions]}>
              <Animated.View testID={`family-actor-motion-${id}`} pointerEvents="none" style={[styles.actorLayer,artDimensions,{transform:[{translateY:id==='cloud'?float:0}]}]}>
                <Image testID={`family-actor-${id}`} source={ACTORS[id]} resizeMode="stretch" fadeDuration={0} accessible={false} style={{width:artDimensions.width,height:artDimensions.height}}
                  onError={imageLoadHandlers[id].onError}
                  onLoad={imageLoadHandlers[id].onLoad}/>
                {failed.includes(id)&&<Text testID={`family-actor-error-${id}`} style={styles.actorError}>{displayName(member)}</Text>}
              </Animated.View>
              {focused===id&&<View pointerEvents="none" style={styles.focused}/>}
            </Pressable>
          );
        })}
        <LinearGradient pointerEvents="none" testID="family-world-foreground" colors={['transparent','#20114DA8','#080B1A']} style={styles.foreground}/>
        <Text pointerEvents="none" style={styles.heart}>♡</Text>
      </View>
      {failed.length>0&&<Text testID="family-art-load-error" accessibilityRole="alert" style={styles.subheading}>Some family artwork could not load. You can still enter.</Text>}
      {selected&&(
        <View testID="canon-companion-detail" style={styles.detail}>
          <View style={styles.detailText}>
            <Text style={styles.detailTitle}>{selected.row==='children'?selected.role:`${selected.name} · ${selected.role}`}</Text>
            <Text style={styles.detailNote}>Part of your Se’kret Bip family</Text>
          </View>
          <Pressable testID="canon-companion-continue" accessibilityRole="button" accessibilityLabel="Continue to Se'kret Bip account setup" onPress={onContinue} style={styles.close}><Text style={styles.closeText}>Enter →</Text></Pressable>
          <Pressable accessibilityRole="button" testID="canon-companion-close" accessibilityLabel="Close family introduction" onPress={()=>setSelected(null)} style={styles.close}><Text style={styles.closeText}>Close</Text></Pressable>
        </View>
      )}
    </View>
  );
}
const styles=StyleSheet.create({
  root:{width:'100%',alignItems:'center',paddingTop:18},
  headingWrap:{alignItems:'center',paddingHorizontal:12,marginBottom:8},
  heading:{color:'#FFF8EC',fontFamily:Platform.select({android:'serif',default:'Georgia'}),fontSize:42,textAlign:'center',fontWeight:'700'},
  headingCompact:{fontSize:27},
  gold:{color:'#FFD16B',fontStyle:'italic'},
  subheading:{color:'#FFF3D9',fontSize:13,textAlign:'center',marginTop:5},
  stage:{position:'relative',overflow:'hidden',alignSelf:'center',backgroundColor: '#080B1A'},
  artwork:{position:'absolute',top:0,left:0},
  moon:{position:'absolute',borderColor:'#B7E8FF',borderWidth:1,shadowColor:'#70BFFF',shadowOpacity:.7,shadowRadius:18},
  sky:{position:'absolute',top:0,bottom:0,left:0,right:0},
  star:{position:'absolute',color:'#FFD698',fontSize:19,textShadowColor:'#F4ADFF',textShadowRadius:9},
  orbit:{position:'absolute',borderWidth:1,borderColor:'#F4BC65',transform:[{rotate:'-14deg'}],opacity:.64},
  actor:{position:'absolute',overflow:'visible'},
  actorLayer:{position:'absolute'},
  actorError:{position:'absolute',bottom:8,left:0,right:0,color:'#FFE6BE',backgroundColor:'#15152D',textAlign:'center',fontSize:12},
  focused:{position:'absolute',top:0,left:0,right:0,bottom:0,borderWidth:2,borderRadius:12,borderColor:'#FFD16B'},
  foreground:{position:'absolute',bottom:0,left:0,right:0,height:'8%'},
  heart:{position:'absolute',bottom:4,right:14,color:'#FFD16B',fontSize:30},
  detail:{width:'94%',flexDirection:'row',flexWrap:'wrap',alignItems:'center',padding:12,gap:8,marginVertical:10,borderColor:'#E8BB62',borderWidth:1,borderRadius:14,backgroundColor:'#15152D'},
  detailText:{flex:1,minWidth:130},
  detailTitle:{color:'#FFE6BE',fontSize:16,fontWeight:'700'},
  detailNote:{color:'#EBD5F7',fontSize:12,marginTop:2},
  close:{minHeight:44,justifyContent:'center',paddingHorizontal:12,borderRadius:8,backgroundColor:'#3D285D'},
  closeText:{color:'#FFFFFF',fontWeight:'700'},
});
