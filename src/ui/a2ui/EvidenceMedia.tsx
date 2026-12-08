import React,{useEffect,useRef,useState} from 'react';
import type {MediaEvidence} from '../../agents/chat_surface.js';
import {useTranslation} from '../i18n.js';

export function EvidenceMedia({item}:{item:MediaEvidence}) {
  const {t} = useTranslation();
  const [open,setOpen] = useState(false);
  const [failed,setFailed] = useState(false);
  const [src,setSrc] = useState('');
  const [playing,setPlaying] = useState(false);
  const player = useRef<HTMLMediaElement|null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!open) return;
    let live = true, url = '';
    const fail = () => {if (live) {setFailed(true);setOpen(false);}};
    const api = window.electronBrowser;
    void api?.chatMedia(item.id,true).then(data => {
      if (!live) return;
      if (!data || typeof data === 'boolean') {fail();return;}
      url = URL.createObjectURL(new Blob([data.bytes],{type:data.mime}));
      setSrc(url);
    }).catch(fail);
    const check = async () => {try {if (!await api?.chatMedia(item.id,false)) fail();} catch {fail();}};
    const timer = window.setInterval(() => void check(),500);
    return () => {live = false;player.current?.pause();window.clearInterval(timer);if (url) URL.revokeObjectURL(url);setSrc('');};
  },[open,item.id]);
  const playback = {src,controls:true,preload:'metadata',tabIndex:0,'aria-label':item.description,
    ref:(node:HTMLMediaElement|null) => {player.current = node;},
    onError:() => {setFailed(true);setOpen(false);},
    onPlay:() => setPlaying(true), onPause:() => setPlaying(false)};
  return <figure className="chat-evidence-media">
    <figcaption>{item.description} · {item.origin}</figcaption>
    {failed && <p role="status">{t('chat.media.unavailable')}</p>}
    {!open && <button type="button" className="btn btn-secondary" onClick={() => {setFailed(false);setOpen(true);}}>{t('chat.media.open')}</button>}
    {open && <button type="button" className="btn btn-secondary" onClick={() => {player.current?.pause();setOpen(false);}}>{t('chat.media.close')}</button>}
    {open && src && item.kind !== 'image' && <button type="button" data-playback aria-label={t(playing ? 'chat.media.pause' : 'chat.media.play')+' · '+item.description}
      className="btn btn-secondary" onClick={() => {
        const element = player.current;
        if (element?.paused) void element.play().catch(() => {setFailed(true);setOpen(false);});
        else element?.pause();
      }}>{t(playing ? 'chat.media.pause' : 'chat.media.play')}</button>}
    {open && src && item.kind === 'audio' && <audio {...playback}/>}
    {open && src && item.kind === 'video' && <video {...playback} playsInline/>}
    {open && src && item.kind === 'image' && <>
      <img src={src} alt={item.description} onError={() => {setFailed(true);setOpen(false);}} onLoad={e=>{
        const target = canvas.current;
        if (!item.crop || !target) return;
        const image = e.currentTarget, {x,y,width,height} = item.crop;
        const scale = Math.min(1,640 / (width*image.naturalWidth),640 / (height*image.naturalHeight));
        target.width = Math.max(1,Math.round(image.naturalWidth*width*scale));
        target.height = Math.max(1,Math.round(image.naturalHeight*height*scale));
        target.getContext('2d')?.drawImage(image,x*image.naturalWidth,y*image.naturalHeight,width*image.naturalWidth,height*image.naturalHeight,0,0,target.width,target.height);
      }}/>
      {item.crop && <canvas ref={canvas} role="img" aria-label={t('chat.media.crop')+' · '+item.description}/>}
    </>}
  </figure>;
}
