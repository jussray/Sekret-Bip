import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const actorIds = ['dad','mom','sy','night','suhana','bip-jr-1','bip-jr-2','bip-jr-3','bip-jr-4','cloud'];
const manifest = JSON.parse(read('assets/family-scene/actors.json'));

// Execute the actual component using a deterministic render/effect fixture.
// React dependencies and Image loading are simulated; the browser regression
// separately witnesses the genuine RNW Image passive effect.
function fixture() {
  let cursor = 0, changes = 0;
  const slots = [];
  const sameDeps = (a, b) => a && b && a.length === b.length && a.every((value, index) => Object.is(value, b[index]));
  const react = {
    createElement(type, props, ...children) { return { type, props: { ...props, children } }; },
    useState(initial) {
      const index = cursor++;
      if (!slots[index]) slots[index] = { value: initial, setter: next => {
        const previous = slots[index].value;
        const result = typeof next === 'function' ? next(previous) : next;
        if (!Object.is(previous, result)) { slots[index].value = result; changes++; }
      }};
      return [slots[index].value, slots[index].setter];
    },
    useMemo(fn, deps) {
      const index = cursor++;
      if (!slots[index] || !sameDeps(slots[index].deps, deps)) slots[index] = { value: fn(), deps };
      return slots[index].value;
    },
    useRef(initial) { const index = cursor++; if (!slots[index]) slots[index] = {current:initial}; return slots[index]; },
    useEffect() { cursor++; },
  };
  const rn = { Animated: { Value: class {}, View: 'AnimatedView' }, Easing: {}, Image: 'Image',
    Platform: { select: choices => choices.default }, Pressable: 'Pressable',
    StyleSheet: { create: styles => styles, absoluteFill: {} }, Text: 'Text', View: 'View',
    useWindowDimensions: () => ({width:1363,height:936}) };
  const source = read('components/companions/CanonCompanionShowcase.tsx');
  const compiled = ts.transpileModule(source,{ compilerOptions:{
    target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.CommonJS, jsx:ts.JsxEmit.React, esModuleInterop:true,
  }}).outputText;
  const module = {exports:{}};
  vm.runInNewContext(compiled, {
    module,exports:module.exports,
    require(name) {
      if(name==='react') return react;
      if(name==='react-native') return rn;
      if(name==='expo-linear-gradient') return { LinearGradient:'LinearGradient' };
      if(name.endsWith('/frontDoorFamilyCanon')) return { FRONT_DOOR_FAMILY:actorIds.map(id=>({id,name:id,role:id,row:id.startsWith('bip-jr')?'children':'companions'})) };
      if(name.endsWith('/actors.json')) return manifest;
      if(name.endsWith('.png')) return name;
      throw Error('Unexpected synthetic import');
    },
  });
  function render() { cursor=0;return module.exports.CanonCompanionShowcase({ motionEnabled:false, onContinue(){} }); }
  function byId(tree, id) {
    if(Array.isArray(tree)){for(const child of tree){const result=byId(child,id);if(result)return result;}return null;}
    if(!tree||typeof tree!=='object')return null;
    if(tree.props?.testID===id)return tree;
    return byId(tree.props?.children,id);
  }
  return { render, byId, changes:()=>changes };
}

test('all ten successful actor loads are no-op updates and cannot restart image effects', () => {
  const f=fixture(), first=f.render();
  const handlers=actorIds.map(id=>f.byId(first,'family-actor-'+id).props);
  for(const h of handlers) h.onLoad();
  assert.equal(f.changes(),0,'already-successful image must never allocate another failed-array state');
  const next=f.render();
  actorIds.forEach((id,i)=>{
    const h=f.byId(next,'family-actor-'+id).props;
    assert.equal(h.onLoad,handlers[i].onLoad,'RNW Image load effect must retain callback identity');
    assert.equal(h.onError,handlers[i].onError,'RNW Image load effect must retain callback identity');
  });
});

test('one actual failed actor produces its fallback once and can genuinely recover', () => {
  const f=fixture(), first=f.render(), id='cloud';
  const original=f.byId(first,'family-actor-'+id).props;
  original.onError(); original.onError();
  assert.equal(f.changes(),1);
  const failing=f.render();
  assert.ok(f.byId(failing,'family-actor-error-'+id));
  assert.ok(f.byId(failing,'family-art-load-error'));
  const handlers=f.byId(failing,'family-actor-'+id).props;
  assert.equal(handlers.onLoad,original.onLoad);
  assert.equal(handlers.onError,original.onError);
  handlers.onLoad(); handlers.onLoad();
  assert.equal(f.changes(),2);
  const recovered=f.render();
  assert.equal(f.byId(recovered,'family-actor-error-'+id),null);
  assert.equal(f.byId(recovered,'family-art-load-error'),null);
});

test('an introduction interaction does not recreate the image loading callbacks', () => {
  const f=fixture(), first=f.render();
  const image=f.byId(first,'family-actor-suhana').props;
  f.byId(first,'family-member-suhana').props.onPress();
  const selected=f.render();
  assert.ok(f.byId(selected,'canon-companion-detail'));
  assert.equal(f.byId(selected,'family-actor-suhana').props.onLoad,image.onLoad);
  assert.equal(f.byId(selected,'family-actor-suhana').props.onError,image.onError);
});
