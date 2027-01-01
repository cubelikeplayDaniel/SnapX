// Desktop entry: no web editor component or web page tabs.
module.exports=function(source){
 const replaceChecked=(from,to)=>{if(!source.includes(from))throw Error('Review desktop audio adapter: '+from);source=source.replace(from,to)};
 if(this.resourcePath.endsWith('/shared-audio-context.js')){
  replaceChecked('const initAudioContext = () => {','initAudioContext = () => { if (AUDIO_CONTEXT) return;');
  replaceChecked('let AUDIO_CONTEXT;', 'let AUDIO_CONTEXT; let initAudioContext;');
  replaceChecked('return AUDIO_CONTEXT;', 'if (!AUDIO_CONTEXT && initAudioContext) initAudioContext(); return AUDIO_CONTEXT;');
  return source;
 }
 if(this.resourcePath.endsWith('/sound-tab.jsx')){
  replaceChecked('details: (sound.sampleCount / sound.rate).toFixed(2),',
    'details: Number.isFinite(sound.sampleCount / sound.rate) ? (sound.sampleCount / sound.rate).toFixed(2) : "--",');
  return source;
 }
 if(this.resourcePath.endsWith('/sound-editor.jsx')){
  replaceChecked('const sprite = state.scratchGui.vm.editingTarget.sprite;', 'const target = state.scratchGui.vm.editingTarget; if (!target) return {unavailable: true}; const sprite = target.sprite;');
  replaceChecked('const audioBuffer = state.scratchGui.vm.getSoundBuffer(index);',`if (!sound || !sound.soundId) return {unavailable: true};
    const player = sprite.soundBank && sprite.soundBank.getSoundPlayer(sound.soundId);
    const audioBuffer = player && player.buffer;
    if (!audioBuffer || !audioBuffer.numberOfChannels || !audioBuffer.length) return {unavailable: true};`);
  replaceChecked(')(SoundEditor);',`)(props => props.unavailable ? <div role="status" className="sx-sound-unavailable">声音尚未载入或无法解码。请切换声音或重新导入音频。</div> : <SoundEditor {...props} />);`);
  return source;
 }
 source=source.replace(/^import SnapXCodeEditor .*$/m,'');
 const start=source.indexOf('<MenuBar'),end=source.indexOf('<DragLayer',start);
 const body=source.slice(start,end);
 const panels=Array.from(body.matchAll(/<TabPanel className=\{tabClassNames.tabPanel\}>([\s\S]*?)<\/TabPanel>/g),m=>m[1]);
 const stage=body.match(/<StageWrapper[\s\S]*?\/>/),targets=body.match(/<TargetPane[\s\S]*?\/>/);
 if(start<0||end<0||panels.length!==4||!stage||!targets)throw Error('Scratch components changed');
 const portal=(jsx,id)=>'{sxPortal(<div className="sx-component">'+jsx+'</div>,document.getElementById("'+id+'"))}';
 return "import {createPortal as sxPortal} from 'react-dom';\n"+source.slice(0,start)+'<React.Fragment>'+[0,2,3].map(i=>portal(panels[i],'view-'+i)).join('')+portal(stage[0],'stage-view')+portal(targets[0],'roles-view')+'<div ref={el=>{if(el){window.snapxSelect=onActivateTab;window.snapxTab=activeTabIndex;window.vm=vm;}}}/></React.Fragment>'+source.slice(end);
};
