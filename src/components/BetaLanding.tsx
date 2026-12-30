import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import { KAIO_WEBSITE_LOGO, KAIO_WEBSITE_LOGO_DARK } from '../lib/kaioWebsiteLogo';
import { loadStr, saveStr } from '../lib/storage';
import { STORAGE_KEYS } from '../lib/storageKeys';
import shotToday from '../assets/beta-shots/today.jpg?inline';
import shotGuided from '../assets/beta-shots/guided.jpg?inline';
import shotTemps from '../assets/beta-shots/temps.jpg?inline';
import shotReceiving from '../assets/beta-shots/receiving.jpg?inline';
import shotCleaning from '../assets/beta-shots/cleaning.jpg?inline';
import shotDiary from '../assets/beta-shots/diary.jpg?inline';
import shotAsk from '../assets/beta-shots/ask.jpg?inline';
import shotVerify from '../assets/beta-shots/verify.jpg?inline';
import shotPin from '../assets/beta-shots/pin.jpg?inline';
import shotCorrective from '../assets/beta-shots/corrective.jpg?inline';
import shotTraining from '../assets/beta-shots/training.jpg?inline';
import shotAlerts from '../assets/beta-shots/alerts.jpg?inline';
import shotOffline from '../assets/beta-shots/offline.jpg?inline';
import shotSetup from '../assets/beta-shots/setup.jpg?inline';
import shotTablet from '../assets/beta-shots/tablet.jpg?inline';
import shotLaptop from '../assets/beta-shots/laptop.jpg?inline';

/* Real screenshots of the Kaio app (captured 2026-12-27 from the local
   build in demo mode, fictional café data — no real records or PINs). */
const SHOTS: Record<string, { src: string; alt: string; ar?: string }> = {
  today: { src: shotToday, alt: 'Kaio Today screen: 100% compliance, all checks done', ar: '540/955' },
  guided: { src: shotGuided, alt: 'Kaio guided checks: tap the fridge temperature', ar: '540/1005' },
  temps: { src: shotTemps, alt: 'Kaio chiller grid with fridge temperatures in range', ar: '540/945' },
  receiving: { src: shotReceiving, alt: 'Kaio expected Bidfood delivery order', ar: '540/1169' },
  cleaning: { src: shotCleaning, alt: 'Kaio cleaning schedule, 8 of 8 areas done', ar: '540/1169' },
  diary: { src: shotDiary, alt: 'Kaio daily diary opening checks ticked', ar: '540/1169' },
  ask: { src: shotAsk, alt: 'Ask Kaio answering a nut allergen question', ar: '540/1169' },
  verifier: { src: shotVerify, alt: 'Kaio verifier readiness score 33, not ready yet, with a fix list', ar: '540/1169' },
  pin: { src: shotPin, alt: 'Kaio PIN sign-in for guided checks', ar: '540/1169' },
  corrective: { src: shotCorrective, alt: 'Kaio corrective action: prep fridge outside safe range, quick-fill fixes', ar: '540/1169' },
  training: { src: shotTraining, alt: 'Kaio staff training quizzes', ar: '540/585' },
  alerts: { src: shotAlerts, alt: 'Kaio Today needs-attention gauge with due and overdue checks', ar: '540/575' },
  offline: { src: shotOffline, alt: 'Kaio backup and restore, data stored on device', ar: '540/795' },
  setup: { src: shotSetup, alt: 'Kaio setup wizard, business details step', ar: '540/735' },
};

/* Beta-only rebuilt landing (Shubh 2026-12-27, motion redo). Gated in Root
   behind __KAIO_BETA__ so main bundle is unchanged. Reel techniques, made
   obvious on phone scroll: parallax layers at different speeds, pinned
   multi-screen morph, split-headline reveal, marquee, odometer numbers,
   checkmark draw, toast stack, delete collapse, dark ink wipe, 3D tilt
   phone with glass float cards, spotlight cards, animated gradient/dot
   grid. Hero/feature/trio screens are real app screenshots, demo data only. */

const CSS = `
.bl{--lime:#a3e635;--lime-d:#3f6212;--ink:#101410;--paper:#fbfbf7;--mut:#2f3d2a;--card:#fff;--line:#e0e7d2;--teal:#0a5e5e;font-family:Inter,system-ui,sans-serif;background:var(--paper);color:var(--ink);overflow-x:clip;position:relative}
.bl.dark{--paper:#0a0d09;--ink:#f2f5ec;--mut:#d3dec6;--card:#141a11;--line:#2a3322}
.bl *{box-sizing:border-box}.bl h1,.bl h2,.bl h3{letter-spacing:-.025em;line-height:1.02;margin:0}
.bl p{color:var(--mut);line-height:1.6}
.bl-progress{position:fixed;top:0;left:0;right:0;height:4px;z-index:80;background:linear-gradient(90deg,var(--lime),#22c55e,#0a5e5e);transform-origin:0 50%;transform:scaleX(0)}
.bl-nav{position:sticky;top:0;z-index:50;display:flex;align-items:center;gap:18px;padding:12px 5vw;background:color-mix(in srgb,var(--paper) 85%,transparent);backdrop-filter:blur(14px);border-bottom:1px solid var(--line)}
.bl-nav img{height:38px}.bl-nav nav{margin-left:auto;display:flex;gap:20px;align-items:center;font-size:15px}
.bl-nav a{color:var(--ink);text-decoration:none;font-weight:600}
.bl-btn{background:linear-gradient(120deg,#bef264,var(--lime) 55%,#65a30d);background-size:180% 100%;color:#16240a;border:0;border-radius:999px;padding:14px 28px;font-weight:800;font-size:16px;cursor:pointer;transition:background-position .4s,box-shadow .25s;box-shadow:0 10px 28px rgba(163,230,53,.45);will-change:transform}
.bl-btn:hover{background-position:90% 0;box-shadow:0 16px 36px rgba(163,230,53,.55)}.bl-btn:active{scale:.96}
.bl-ghost{background:transparent;color:var(--ink);border:2px solid var(--line);box-shadow:none}
.bl-icon{background:var(--card);border:1px solid var(--line);border-radius:999px;width:44px;height:44px;cursor:pointer;font-size:19px;color:var(--ink);transition:transform .3s}
.bl-icon:hover{transform:rotate(24deg) scale(1.08)}
/* ---------- hero: animated gradient + moving dot grid + parallax blobs ---------- */
.bl-hero{position:relative;display:grid;grid-template-columns:1.05fr .95fr;gap:40px;align-items:center;padding:76px 5vw 64px;overflow:clip;isolation:isolate}
.bl-dots{position:absolute;inset:-40% 0;z-index:-3;background-image:radial-gradient(rgba(101,163,13,.34) 1.6px,transparent 1.7px);background-size:26px 26px;animation:bldots 14s linear infinite;mask-image:radial-gradient(75% 70% at 50% 40%,#000 30%,transparent 100%)}
@keyframes bldots{to{background-position:52px 104px}}
.bl-blob{position:absolute;border-radius:50%;filter:blur(46px);z-index:-2;pointer-events:none;will-change:transform}
.bl-blob.b1{width:560px;height:560px;right:-120px;top:-180px;background:radial-gradient(circle,rgba(163,230,53,.75),rgba(163,230,53,0) 65%);animation:blblob 9s ease-in-out infinite alternate}
.bl-blob.b2{width:440px;height:440px;left:-160px;bottom:-200px;background:radial-gradient(circle,rgba(20,184,166,.5),rgba(20,184,166,0) 65%);animation:blblob 11s ease-in-out infinite alternate-reverse}
.bl-blob.b3{width:300px;height:300px;left:38%;top:6%;background:radial-gradient(circle,rgba(250,204,21,.42),rgba(250,204,21,0) 65%);animation:blblob 7s ease-in-out infinite alternate}
@keyframes blblob{from{scale:1;rotate:0deg}to{scale:1.22;rotate:24deg}}
.bl-ghostword{position:absolute;z-index:-1;font-weight:900;font-size:clamp(90px,17vw,240px);letter-spacing:-.03em;color:transparent;-webkit-text-stroke:2px rgba(101,163,13,.28);white-space:nowrap;pointer-events:none;will-change:transform;line-height:1}
.bl.dark .bl-ghostword{-webkit-text-stroke-color:rgba(163,230,53,.3)}
.bl-eyebrow{display:inline-block;background:var(--ink);color:var(--lime);border-radius:999px;padding:7px 16px;font-size:13px;font-weight:800;letter-spacing:.09em;text-transform:uppercase;animation:blpop .7s cubic-bezier(.2,1.6,.4,1) both}
@keyframes blpop{from{opacity:0;transform:translateY(18px) scale(.85)}}
.bl-hero h1{font-size:clamp(48px,7vw,92px);font-weight:900;margin:20px 0;color:#101410}
.bl.dark .bl-hero h1{color:#f2f5ec}
.bl-word{display:inline-block;overflow:hidden;vertical-align:bottom;padding-bottom:.08em;margin-bottom:-.08em}
.bl-word>span{display:inline-block;transform:translateY(115%) rotate(4deg);animation:blword .9s cubic-bezier(.16,1.2,.3,1) forwards;animation-delay:calc(var(--i)*.09s + .05s)}
@keyframes blword{to{transform:none}}
.bl-hero h1 em{display:block;font-style:normal;background:linear-gradient(95deg,#3f6212,#65a30d 35%,#a3e635 55%,#0a5e5e 85%,#3f6212);background-size:220% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;-webkit-text-fill-color:transparent;animation:blgrad 5s linear infinite}
.bl.dark .bl-hero h1 em{background-image:linear-gradient(95deg,#a3e635,#d9f99d 40%,#2dd4bf 75%,#a3e635)}
.bl-dot{-webkit-text-fill-color:#4d7c0f;color:#4d7c0f}
.bl.dark .bl-dot{-webkit-text-fill-color:#a3e635;color:#a3e635}
@keyframes blgrad{to{background-position:220% 0}}
.bl-hero .sub{font-size:19px;max-width:540px;color:#26331f;font-weight:500;animation:blfade .55s .15s both}
.bl.dark .bl-hero .sub{color:#dbe6cf}
@keyframes blfade{from{opacity:0;transform:translateY(22px)}}
.bl-hero-cta{display:flex;gap:14px;margin-top:30px;flex-wrap:wrap;animation:blfade .55s .25s both}
.bl-ticks{display:flex;gap:16px;flex-wrap:wrap;margin-top:24px;font-weight:700;font-size:15px;animation:blfade .55s .35s both}
.bl-ticks span{display:inline-flex;gap:6px;align-items:center}
.bl-cue{position:absolute;left:50%;bottom:14px;translate:-50% 0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--mut);animation:blcue 1.8s ease-in-out infinite}
@keyframes blcue{0%,100%{transform:translateY(0);opacity:.65}50%{transform:translateY(9px);opacity:1}}
/* ---------- 3D phone + glass floats ---------- */
.bl-stage{perspective:1300px;display:flex;justify-content:center;position:relative;padding:26px 0;animation:blphonein 1.1s .35s cubic-bezier(.16,1.15,.3,1) both}
@keyframes blphonein{from{opacity:0;transform:translateY(90px) rotateX(18deg)}}
.bl-phone{width:300px;border-radius:44px;background:linear-gradient(160deg,#2b2f2b,#0c0e0c 60%);padding:11px;box-shadow:0 50px 90px rgba(20,40,10,.42),0 0 0 1px rgba(255,255,255,.14) inset,0 0 90px rgba(163,230,53,.35);transform-style:preserve-3d;flex:none;position:relative}
.bl-phone::after{content:"";position:absolute;inset:0;border-radius:44px;background:linear-gradient(115deg,transparent 30%,rgba(255,255,255,.22) 48%,transparent 62%);background-size:250% 100%;animation:blshine 4.5s ease-in-out infinite;pointer-events:none}
@keyframes blshine{0%,55%{background-position:120% 0}90%,100%{background-position:-60% 0}}
.bl-shot{display:block;width:100%;height:100%;object-fit:contain;object-position:top center;border-radius:37px;background:#f4f7f4}
.bl-phone .bl-shot{aspect-ratio:390/844;height:auto}
.bl-device .bl-shot{border-radius:inherit}
.bl-screen{background:#f4f7f4;border-radius:34px;overflow:hidden;min-height:560px;color:#14201c;font-size:14px}
.bl-float{position:absolute;z-index:3;will-change:transform}
.bl-float-in{background:rgba(255,255,255,.78);backdrop-filter:blur(12px);border:1px solid rgba(255,255,255,.75);border-radius:18px;padding:13px 17px;box-shadow:0 22px 44px rgba(20,40,10,.26);color:#14201c;font-size:14px;animation:blfloat 4.6s ease-in-out infinite;transform:translateZ(70px)}
.bl.dark .bl-float-in{background:rgba(24,32,20,.82);color:#eef5e2;border-color:rgba(163,230,53,.35)}
@keyframes blfloat{0%,100%{transform:translateZ(70px) translateY(0) rotate(-1deg)}50%{transform:translateZ(70px) translateY(-14px) rotate(1.2deg)}}
/* ---------- marquee ---------- */
.bl-marquee{overflow:clip;background:var(--ink);color:var(--lime);padding:16px 0;rotate:-1.1deg;scale:1.03;margin:8px 0}
.bl-marquee-track{display:flex;gap:0;width:max-content;animation:blmarq 26s linear infinite;font-weight:900;font-size:19px;letter-spacing:.04em;text-transform:uppercase;white-space:nowrap}
.bl-marquee-track span{padding:0 18px}
.bl-marquee-track i{color:#f2f5ec;font-style:normal}
@keyframes blmarq{to{transform:translateX(-50%)}}
/* ---------- sections / reveals ---------- */
.bl-sec{padding:84px 5vw;position:relative;overflow:clip}
.bl-sec.alt{background:var(--card)}
.bl-sec h2{font-size:clamp(34px,4.8vw,58px);font-weight:900;max-width:860px}
.bl-sec h2 .u{background:linear-gradient(transparent 62%,rgba(163,230,53,.65) 62%);background-size:0 100%;background-repeat:no-repeat;transition:background-size 1s .35s cubic-bezier(.2,.9,.3,1)}
.bl-reveal.in h2 .u,.bl-sec.in h2 .u{background-size:100% 100%}
.bl-lead{font-size:18px;max-width:680px;margin-top:16px}
.bl-reveal{opacity:1}
.bl-reveal.pre{opacity:0;transition:opacity .85s ease,transform .95s cubic-bezier(.16,1.1,.3,1);transition-delay:var(--d,0s)}
.bl-reveal.pre.rv{transform:translateY(56px)}
.bl-reveal.pre.rv-l{transform:translateX(-72px) rotate(-1.2deg)}
.bl-reveal.pre.rv-r{transform:translateX(72px) rotate(1.2deg)}
.bl-reveal.pre.rv-z{transform:translateY(70px) scale(.9) rotateX(10deg)}
.bl-reveal.pre.in{opacity:1;transform:none}
.bl-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:18px;margin-top:40px}
.bl-card{position:relative;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:26px;overflow:clip;transition:transform .3s cubic-bezier(.2,1.4,.4,1),box-shadow .3s}
.bl-card::before{content:"";position:absolute;inset:0;background:radial-gradient(340px circle at var(--mx,50%) var(--my,50%),rgba(163,230,53,.34),transparent 65%);opacity:0;transition:opacity .35s;pointer-events:none}
.bl-card:hover{transform:translateY(-7px) rotate(-.4deg);box-shadow:0 24px 48px rgba(20,40,10,.18)}
.bl-card:hover::before{opacity:1}
.bl-card h3{font-size:21px;font-weight:900;margin-bottom:8px;position:relative}
.bl-card p{position:relative;margin:0}
/* ---------- stats / odometer ---------- */
.bl-stats{background:linear-gradient(115deg,#16240a 0%,#1e3a0e 48%,#0a4a4a 100%);color:#f2f5ec;padding:64px 5vw;display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:34px;text-align:center;position:relative;overflow:clip}
.bl-stat b{font-size:clamp(44px,6vw,68px);font-weight:900;color:var(--lime);display:block;line-height:1}
.bl-stat>span{font-weight:700;opacity:.92;display:block;margin-top:10px}
.odo{display:inline-flex;overflow:hidden;height:1.08em;line-height:1.08;vertical-align:baseline;margin-bottom:-.08em;font-size:inherit;font-variant-numeric:tabular-nums}
.odo-col{display:flex;flex-direction:column;transition:transform 1.25s cubic-bezier(.16,1,.3,1)}
.odo-col i{font-style:normal;height:1.08em;line-height:1.08;display:block;font-size:inherit;width:.62em;text-align:center}
/* ---------- micro-interaction demos ---------- */
.bl-micro{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:18px;margin-top:40px}
.bl-demo-stage{min-height:190px;display:grid;place-items:center;position:relative;padding:18px 0}
.bl-toast{position:absolute;left:50%;width:min(300px,86%);background:#16240a;color:#eef5e2;border:1px solid rgba(163,230,53,.5);border-radius:16px;padding:13px 16px;font-weight:700;box-shadow:0 20px 40px rgba(0,0,0,.3);transition:all .55s cubic-bezier(.2,1.3,.35,1)}
.bl-del-row{display:flex;justify-content:space-between;align-items:center;background:var(--paper);border:1px solid var(--line);border-radius:14px;padding:13px 16px;margin:0 auto 10px;width:min(320px,90%);font-weight:700;overflow:hidden;transition:all .6s cubic-bezier(.5,0,.2,1)}
.bl-bigcheck{width:120px;height:120px}
.bl-bigcheck .track{stroke:rgba(101,163,13,.18);fill:none;stroke-width:5}
.bl-bigcheck .ring{stroke:#65a30d;fill:none;stroke-width:5;stroke-linecap:round;stroke-dasharray:330;stroke-dashoffset:0}
.bl-bigcheck path{stroke:#16a34a;fill:none;stroke-width:9;stroke-linecap:round;stroke-linejoin:round;stroke-dasharray:110;stroke-dashoffset:0}
.bl-bigcheck.go .ring{animation:bldrawhold 4.5s ease infinite}
.bl-bigcheck.go path{animation:bldrawhold2 4.5s ease infinite}
@keyframes bldrawhold{0%{stroke-dashoffset:330;opacity:1}12%{stroke-dashoffset:0;opacity:1}98%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes bldrawhold2{0%,6%{stroke-dashoffset:110;opacity:1}18%{stroke-dashoffset:0;opacity:1}98%{stroke-dashoffset:0;opacity:1}100%{stroke-dashoffset:0;opacity:0}}
@keyframes bldraw{to{stroke-dashoffset:0}}
/* ---------- features ---------- */
.bl-feat{display:grid;grid-template-columns:1fr 360px;gap:52px;align-items:center;padding:72px 5vw;border-top:1px solid var(--line);position:relative;overflow:clip}
.bl-feat.flip{grid-template-columns:360px 1fr}.bl-feat.flip .bl-copy{order:2}
.bl-feat h3{font-size:clamp(28px,3.6vw,44px);font-weight:900}
.bl-feat ul{padding-left:20px;color:var(--mut);line-height:2;font-size:16px}
.bl-tag{display:inline-block;background:rgba(163,230,53,.28);color:var(--lime-d);border-radius:999px;padding:5px 13px;font-size:12px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;margin-bottom:14px}
.bl.dark .bl-tag{color:var(--lime)}
.bl-tag.soon{background:rgba(245,158,11,.22);color:#92400e}.bl.dark .bl-tag.soon{color:#fbbf24}
.bl-feat-phone{perspective:1100px}
.bl-mini{width:320px;margin:0 auto;will-change:transform}
.bl-mini .bl-screen{min-height:500px}
.bl-demo{text-align:center;font-size:12px;color:var(--mut);margin-top:26px}
.bl-morph{position:relative}.bl-morph .bl-shot{position:absolute;inset:12px;width:calc(100% - 24px);height:calc(100% - 24px)}
.bl-prob{background:rgba(239,68,68,.1);border-left:5px solid #ef4444;border-radius:14px;padding:15px 19px;margin:18px 0}
.bl-prob b{color:#b91c1c;text-transform:uppercase;font-size:12px;letter-spacing:.09em}.bl.dark .bl-prob b{color:#fca5a5}
.bl-prob p{margin:6px 0 0;color:var(--ink);font-weight:600}
.bl-sol{border-left:5px solid var(--lime);border-radius:14px;padding:6px 19px;margin:18px 0}
.bl-sol b{color:var(--lime-d);text-transform:uppercase;font-size:12px;letter-spacing:.09em}.bl.dark .bl-sol b{color:var(--lime)}
/* ---------- pricing / cta / footer ---------- */
.bl-price{display:grid;grid-template-columns:repeat(auto-fit,minmax(270px,1fr));gap:20px;margin-top:42px}
.bl-big{font-size:56px;font-weight:900;line-height:1.05}
.bl-cta{text-align:center;opacity:1;background:radial-gradient(640px 340px at 50% 0%,rgba(163,230,53,.32),transparent 65%),var(--card)}
.bl-cta h2{margin:20px auto}.bl-cta>img{display:block;margin:0 auto}
.bl-foot{background:var(--paper);padding:52px 5vw;border-top:1px solid var(--line);display:flex;gap:24px;flex-wrap:wrap;align-items:center}
.bl-ink{position:fixed;border-radius:50%;pointer-events:none;z-index:70;transform:translate(-50%,-50%);animation:blink .7s cubic-bezier(.4,0,.2,1) forwards}
@keyframes blink{to{width:320vmax;height:320vmax}}
/* ---------- multi-screen pinned morph ---------- */
.bl-multi{height:340vh;position:relative;background:linear-gradient(180deg,var(--paper),color-mix(in srgb,var(--lime) 14%,var(--paper)),var(--paper))}
.bl-multi-sticky{position:sticky;top:0;height:100vh;display:grid;place-items:center;overflow:clip;padding:76px 4vw 26px;perspective:1400px}
.bl-device{background:linear-gradient(160deg,#2b2f2b,#0c0e0c 60%);padding:12px;box-shadow:0 50px 90px rgba(20,40,10,.4),0 0 80px rgba(163,230,53,.3);margin:0 auto;will-change:transform,width,height}
.bl-device .bl-screen{min-height:0;height:100%}
.bl-trio{display:flex;gap:10px;align-items:flex-end;justify-content:center;flex-wrap:nowrap;width:100%}
.bl-trio .bl-device{flex:none;overflow:hidden;padding:7px}
.bl-device{overflow:hidden}
.bl-laptop-base{height:11px;margin:2px -4.5% 0;background:linear-gradient(180deg,#3a3f3a,#141714);border-radius:3px 3px 14px 14px;box-shadow:0 18px 30px rgba(20,40,10,.35);position:relative}
.bl-laptop-base::before{content:"";position:absolute;top:0;left:50%;translate:-50% 0;width:16%;height:4px;background:rgba(255,255,255,.22);border-radius:0 0 6px 6px}
.bl-trio .bl-shot{height:auto;object-fit:contain}
.bl-trio .as-body{padding:9px;gap:8px}.bl-trio .as-card{padding:9px}.bl-trio .as-head{padding:11px}
.bl-cap{text-align:center;font-weight:900;font-size:clamp(27px,4vw,46px);margin-bottom:8px;animation:blcap .55s cubic-bezier(.2,1.4,.4,1) both}
@keyframes blcap{from{opacity:0;transform:translateY(26px) scale(.94)}}
.bl-cap-sub{text-align:center;color:var(--mut);margin:0 auto 26px;font-size:17px;max-width:min(680px,92vw);padding:0 12px;line-height:1.55}
.bl-cap-sub .bl-tag{margin:4px 0 0 6px;vertical-align:middle}
.bl-multi .bl-ghostword{font-size:clamp(34px,8.2vw,140px);left:0;right:0;text-align:center;letter-spacing:-.02em}
.bl-dots-nav{display:flex;gap:9px;justify-content:center;margin-top:26px}
.bl-dots-nav i{width:10px;height:10px;border-radius:99px;background:var(--line);transition:all .4s}
.bl-dots-nav i.on{width:34px;background:var(--lime)}
/* ---------- app screen bits (teal app identity) ---------- */
.as-head{background:var(--teal);color:#fff;padding:18px}
.as-head b{font-size:19px}.as-body{padding:16px;display:grid;gap:12px}
.as-card{background:#fff;border-radius:16px;padding:14px;box-shadow:0 2px 10px rgba(10,60,60,.08)}
.as-row{display:flex;justify-content:space-between;align-items:center;gap:10px}
.as-pill{border-radius:999px;padding:3px 10px;font-size:12px;font-weight:800}
.as-ok{background:#dcfce7;color:#166534}.as-due{background:#fef3c7;color:#92400e}.as-bad{background:#fee2e2;color:#991b1b}
.as-btn{background:var(--teal);color:#fff;border-radius:12px;padding:12px;text-align:center;font-weight:800}
.as-ring{width:118px;height:118px;border-radius:50%;background:conic-gradient(#16a34a 0 33%,#e5e7eb 33% 100%);display:grid;place-items:center;margin:6px auto;animation:blring 2.4s ease-in-out infinite}
@keyframes blring{0%,100%{scale:1}50%{scale:1.05}}
.as-ring i{width:92px;height:92px;background:#fff;border-radius:50%;display:grid;place-items:center;font-style:normal;font-size:30px;font-weight:900;color:#14532d}
.as-check{width:26px;height:26px;flex:none}
.as-check circle{stroke:#16a34a;fill:none;stroke-width:2.4;stroke-dasharray:70;stroke-dashoffset:70;animation:bldraw .7s .3s forwards}
.as-check path{stroke:#16a34a;fill:none;stroke-width:3;stroke-linecap:round;stroke-dasharray:24;stroke-dashoffset:24;animation:bldraw .45s .8s forwards}
.as-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
.as-temp{font-size:26px;font-weight:900;color:#0a5e5e}
.as-nav{display:flex;justify-content:space-around;padding:12px 6px;border-top:1px solid #e5e7eb;background:#fff;font-size:11px;color:#5b6b66;font-weight:700}

/* ---------- premium polish pass (award-level hierarchy/spacing) ---------- */
.bl{font-feature-settings:"ss01","cv11";-webkit-font-smoothing:antialiased;text-rendering:optimizeLegibility}
.bl h1,.bl h2,.bl h3{text-wrap:balance}
.bl p{text-wrap:pretty}
.bl-sec,.bl-feat,.bl-hero,.bl-foot{padding-left:max(5vw,calc((100vw - 1320px)/2));padding-right:max(5vw,calc((100vw - 1320px)/2))}
.bl-nav{padding-left:max(5vw,calc((100vw - 1320px)/2));padding-right:max(5vw,calc((100vw - 1320px)/2))}
.bl-nav img{height:42px}
.bl-hero{padding-top:96px;padding-bottom:88px;gap:56px}
.bl-hero h1{font-size:clamp(54px,7.4vw,104px);letter-spacing:-.035em}
.bl-hero .sub{font-size:20px;line-height:1.65;max-width:560px}
.bl-eyebrow{box-shadow:0 10px 26px rgba(16,20,16,.28)}
.bl-btn{padding:16px 32px;font-size:17px;letter-spacing:-.01em}
.bl-sec{padding-top:110px;padding-bottom:110px}
.bl-sec h2{font-size:clamp(38px,5.2vw,66px);letter-spacing:-.032em}
.bl-lead{font-size:19px;line-height:1.7}
.bl-card{border-radius:26px;padding:32px;box-shadow:0 1px 2px rgba(20,40,10,.05),0 18px 44px -22px rgba(20,40,10,.28)}
.bl-card h3{font-size:23px;letter-spacing:-.02em}
.bl-card p{font-size:16px;line-height:1.7}
.bl-feat{padding-top:96px;padding-bottom:96px;gap:64px}
.bl-feat h3{font-size:clamp(32px,4vw,50px);letter-spacing:-.03em;margin-bottom:6px}
.bl-feat-num{font-size:15px;font-weight:900;letter-spacing:.22em;color:var(--lime-d);display:block;margin-bottom:16px}
.bl.dark .bl-feat-num{color:var(--lime)}
.bl-feat-num::after{content:"";display:block;height:2px;width:56px;margin-top:12px;background:linear-gradient(90deg,var(--lime),transparent);border-radius:2px}
.bl-prob,.bl-sol{border-radius:18px;padding:20px 24px}
.bl-prob p,.bl-sol p{font-size:17px;line-height:1.65}
.bl-feat ul{line-height:2.15;font-size:16.5px}
.bl-tag{padding:7px 15px;letter-spacing:.1em}
.bl-phone{border-radius:48px;padding:12px}
.bl-phone:has(.bl-screen)::before{content:"";position:absolute;top:22px;left:50%;translate:-50% 0;width:96px;height:26px;background:#0c0e0c;border-radius:99px;z-index:4}
.bl-screen{border-radius:37px}
.as-head{padding:52px 20px 18px}
.as-head b{font-size:21px;letter-spacing:-.02em}
.as-body{padding:18px;gap:13px}
.as-card{border-radius:18px;padding:16px;box-shadow:0 1px 2px rgba(10,60,60,.06),0 12px 28px -18px rgba(10,60,60,.35)}
.as-btn{border-radius:14px;padding:14px}
.bl-float-in{border-radius:20px;padding:15px 19px;font-size:15px}
.bl-stats{padding-top:84px;padding-bottom:84px}
.bl-stat>span{font-size:16px}
.bl-big{font-size:64px;letter-spacing:-.03em}
.bl-cap{letter-spacing:-.03em}
.bl-foot{padding-top:64px;padding-bottom:64px}
.bl-marquee{padding:19px 0}
@media(max-width:860px){.bl-sec{padding-top:76px;padding-bottom:76px}.bl-feat{padding-top:68px;padding-bottom:68px;gap:36px}.bl-hero{padding-top:60px;padding-bottom:72px}.bl-card{padding:26px}}

@media(max-width:860px){
  .bl-stage{margin-top:22px;padding:64px 10px 76px}
  .bl-float{max-width:47vw;transform:none!important}
  .bl-float-in{font-size:13px;padding:10px 13px;border-radius:15px}
  .bl-float.f1{left:2vw!important;right:auto!important;top:14px!important}
  .bl-float.f2{right:2vw!important;left:auto!important;top:64px!important}
  .bl-float.f3{left:2vw!important;right:auto!important;bottom:0!important}
  .bl-float.f4{right:2vw!important;left:auto!important;bottom:72px!important}
  .bl-phone{width:min(300px,82vw)}
  .bl-mini{width:min(320px,86vw)}
  .bl-cap{font-size:clamp(25px,7.4vw,34px);padding:0 10px}
  .bl-cap-sub{font-size:15.5px}
  .bl-hero,.bl-feat,.bl-feat.flip{grid-template-columns:1fr}
  .bl-feat.flip .bl-copy{order:0}
  .bl-nav nav a{display:none}
  .bl-hero{padding-top:52px}
  .bl-sec,.bl-feat{padding-left:6vw;padding-right:6vw}
}

/* ---------- lead-designer pass 2026-12-28 (12 issues) ---------- */
.bl{--mut:#24301e}
.bl.dark{--mut:#e6efda}
.bl-nav{background:color-mix(in srgb,var(--paper) 93%,transparent);backdrop-filter:blur(18px) saturate(1.4);-webkit-backdrop-filter:blur(18px) saturate(1.4);box-shadow:0 8px 30px rgba(20,40,10,.10);transition:padding .3s}
.bl-nav.compact{padding-top:6px;padding-bottom:6px}
.bl-nav.compact img{height:32px}
.bl-nav img{transition:height .3s}
.bl-shot{opacity:1!important;visibility:visible;background:#eef3ea;min-height:120px}
.bl-phone{background:linear-gradient(160deg,#3a403a,#171a17 60%)}
.bl-phone::after{opacity:.35}
@keyframes blphonein{from{transform:translateY(46px) rotateX(10deg)}}
.bl-sec h2 .u,.bl-cta h2 .u{color:#16240a;background-image:linear-gradient(#a3e635,#a3e635);background-size:0 100%;background-position:0 100%;padding:.02em .16em;border-radius:.18em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.bl-reveal.in h2 .u,.bl-sec.in h2 .u{background-size:100% 100%}
.bl-tag{color:#2c4a08;background:rgba(163,230,53,.42)}
.bl-marquee-track{animation-duration:44s}
.bl-reveal.pre.rv{transform:translateY(34px)}
.bl-reveal.pre.rv-l{transform:translateX(-40px)}
.bl-reveal.pre.rv-r{transform:translateX(40px)}
.bl-reveal.pre.rv-z{transform:translateY(40px) scale(.96)}
.bl-callout{display:inline-block;margin-top:14px;background:#16240a;color:#d9f99d;font-weight:800;font-size:14px;border-radius:999px;padding:9px 16px;box-shadow:0 12px 28px rgba(20,40,10,.25)}
.bl-theme{padding:54px 5vw 8px;position:relative;overflow:clip}
.bl-theme h2{font-size:clamp(30px,4.4vw,52px);font-weight:900}
.bl-theme p{max-width:640px;font-size:17px}
.bl-theme.alt-theme{background:var(--card)}
.bl-feat.group-alt{background:color-mix(in srgb,var(--lime) 6%,var(--paper))}
.bl-mininav{position:sticky;top:64px;z-index:45;display:flex;gap:8px;align-items:center;overflow-x:auto;padding:10px 5vw;background:color-mix(in srgb,var(--paper) 92%,transparent);backdrop-filter:blur(14px);border-bottom:1px solid var(--line);scrollbar-width:none}
.bl-mininav::-webkit-scrollbar{display:none}
.bl-mininav a[aria-current="true"]{background:#16240a;color:var(--lime);border-color:#16240a}
.bl-theme,.bl-feat,#features,#pricing,#soon{scroll-margin-top:138px}
.bl-device-label{text-align:center;font-weight:900;font-size:13px;letter-spacing:.08em;text-transform:uppercase;margin-top:10px;color:var(--mut)}
.bl-dots-nav button{border:0;background:transparent;cursor:pointer;padding:6px 2px;font:inherit;color:var(--mut);font-weight:800;font-size:12px;display:grid;justify-items:center;gap:5px}
.bl-dots-nav button i{display:block}
.bl-dots-nav button[aria-current="true"]{color:var(--ink)}
.bl-mininav a{flex:none;color:var(--ink);text-decoration:none;font-weight:800;font-size:14px;border:1px solid var(--line);background:var(--card);border-radius:999px;padding:8px 14px}
.bl-mininav span{flex:none;font-weight:900;color:var(--lime-d);font-size:13px;letter-spacing:.08em}
.bl.dark .bl-mininav span{color:var(--lime)}
.bl-price-unit{display:inline-flex;align-items:baseline;gap:.08em;white-space:nowrap}
.bl-price ul{padding-left:20px;line-height:2;color:var(--mut);font-size:16px;margin:14px 0 22px}
.bl-trustline{margin-top:16px;font-size:14.5px;font-weight:650;max-width:540px}
.bl-trustline a{color:var(--lime-d);font-weight:850}
.bl.dark .bl-trustline a{color:var(--lime)}
.bl-foot-links{display:flex;gap:18px;flex-wrap:wrap;font-weight:800}
.bl-foot-links a{color:var(--ink)}
.bl-tabs{display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin:18px 0 22px}
.bl-tabs button{border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;padding:10px 18px;font-weight:850;cursor:pointer;font-size:15px}
.bl-tabs button[aria-selected="true"]{background:#16240a;color:var(--lime);border-color:#16240a}
.bl-multi-mobile{padding:56px 5vw;background:linear-gradient(180deg,var(--paper),color-mix(in srgb,var(--lime) 14%,var(--paper)),var(--paper));position:relative;overflow:clip}
.bl-framewrap{position:relative;width:fit-content;max-width:94vw;margin:0 auto}
.bl-demo-pill{position:absolute;top:14px;right:14px;z-index:5;background:#16240a;color:var(--lime);font-size:11px;font-weight:900;letter-spacing:.08em;border-radius:999px;padding:6px 11px;text-transform:uppercase}
@media(max-width:860px){
  .bl-hero{padding-top:30px;padding-bottom:44px;gap:8px}
  .bl-hero h1{font-size:clamp(44px,13vw,60px);margin:14px 0}
  .bl-hero .sub{font-size:17px;line-height:1.55}
  .bl-hero-cta{display:grid;grid-template-columns:1fr auto;gap:10px;margin-top:20px}
  .bl-hero-cta .bl-btn{padding:14px 18px;font-size:15.5px}
  .bl-ticks{display:grid;grid-template-columns:1fr 1fr;gap:10px 14px;margin-top:18px;font-size:14.5px}
  .bl-stage{margin-top:6px;padding:52px 6px 60px}
  .bl-phone{width:min(262px,74vw)}
  .bl-sec{padding-top:50px;padding-bottom:50px}
  .bl-feat{padding-top:46px;padding-bottom:46px;gap:26px}
  .bl-card{padding:21px}
  .bl-grid,.bl-micro{margin-top:26px;gap:14px}
  .bl-demo-stage{min-height:152px}
  .bl-stats{padding-top:48px;padding-bottom:48px;gap:24px}
  .bl-theme{padding:42px 6vw 2px}
  .bl-mininav{top:58px;padding-left:6vw;padding-right:6vw}
  .bl-nav{padding-top:8px;padding-bottom:8px}
  .bl-nav .bl-btn{padding:11px 18px;font-size:15px}
  .bl-blob{opacity:.55}
  .bl-big{font-size:50px}
  .bl-cue{display:none}
}

@media(prefers-reduced-motion:reduce){
  .bl *{animation:none!important;transition:none!important}
  .bl-reveal{opacity:1!important;transform:none!important}
  .bl-word>span{transform:none}
  .bl-marquee-track{animation:none!important}
  .bl-bigcheck .ring,.bl-bigcheck path{stroke-dashoffset:0!important;opacity:1!important}
}
`;

const reducedMotion = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

function Check() {
  return (<svg className="as-check" viewBox="0 0 26 26" aria-hidden><circle cx="13" cy="13" r="11" /><path d="M8 13.5l3.5 3.5L18 9.5" /></svg>);
}
function Phone({ title, children, mini }: { title: string; children: ReactNode; mini?: boolean }) {
  return (
    <div className={mini ? 'bl-phone bl-mini' : 'bl-phone'}>
      <div className="bl-screen">
        <div className="as-head"><b>Kaio</b> <span style={{ opacity: .85 }}>· {title}</span></div>
        <div className="as-body">{children}</div>
        <div className="as-nav"><span>Today</span><span>Checks</span><span>Records</span><span>Verify</span><span>More</span></div>
      </div>
    </div>
  );
}
function ShotPhone({ shot, mini, eager }: { shot: { src: string; alt: string; ar?: string }; mini?: boolean; eager?: boolean }) {
  return (
    <div className={mini ? 'bl-phone bl-mini' : 'bl-phone'}>
      <img className="bl-shot" src={shot.src} alt={shot.alt} loading={eager ? 'eager' : 'lazy'} decoding="async" style={shot.ar ? { aspectRatio: shot.ar } : undefined} />
    </div>
  );
}
const Row = ({ l, r, pill }: { l: string; r: string; pill?: string }) => (
  <div className="as-card as-row"><span>{l}</span><span className={`as-pill ${pill ?? 'as-ok'}`}>{r}</span></div>
);

/* Odometer: digit columns roll up when scrolled into view (reel transition). */
function Odometer({ value, suffix = '' }: { value: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [go, setGo] = useState(reducedMotion());
  useEffect(() => {
    if (go) return;
    const el = ref.current; if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { setGo(true); io.disconnect(); } }), { threshold: .4 });
    io.observe(el); return () => io.disconnect();
  }, [go]);
  const digits = String(value).split('');
  return (
    <span className="odo" ref={ref} aria-label={`${value}${suffix}`}>
      {digits.map((d, i) => (
        <span className="odo-col" key={i} style={{ transform: go ? `translateY(-${Number(d) * 1.08}em)` : 'translateY(0)', transitionDelay: `${i * .14}s` }} aria-hidden>
          {Array.from({ length: 10 }, (_, n) => <i key={n}>{n}</i>)}
        </span>
      ))}
      {suffix && <span aria-hidden>{suffix}</span>}
    </span>
  );
}

/* Live micro-interaction demos: toast stack, delete collapse, checkmark draw. */
function MicroDemos() {
  const ref = useRef<HTMLDivElement>(null);
  const checkRef = useRef<HTMLDivElement>(null);
  const [step, setStep] = useState(reducedMotion() ? 3 : 1); // prefilled: first toast visible immediately, no blank delay
  const [checkGo, setCheckGo] = useState(() => typeof window !== 'undefined' && !('IntersectionObserver' in window)); // static fully-drawn tick until card scrolls into view
  useEffect(() => {
    if (reducedMotion()) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const el = ref.current; if (!el) return;
    if (!('IntersectionObserver' in window)) { timer = setInterval(() => setStep((s) => (s + 1) % 5), 1500); return () => clearInterval(timer); }
    const io = new IntersectionObserver((es) => es.forEach((e) => {
      if (e.isIntersecting && !timer) timer = setInterval(() => setStep((s) => (s + 1) % 5), 1500);
      if (!e.isIntersecting && timer) { clearInterval(timer); timer = undefined; }
    }), { threshold: .25 });
    io.observe(el);
    const cio = new IntersectionObserver((es) => es.forEach((e) => setCheckGo(e.isIntersecting)), { threshold: .35 });
    if (checkRef.current) cio.observe(checkRef.current);
    return () => { io.disconnect(); cio.disconnect(); if (timer) clearInterval(timer); };
  }, []);
  const toasts = ['✓ Opening checks saved', '✓ Milk fridge 3.2°C logged', '✓ Delivery received · PIN signed'];
  return (
    <div className="bl-micro" ref={ref}>
      <div className="bl-card bl-reveal rv">
        <h3>Saves you can see</h3><p>Saves confirm in a stack you can expand — nothing blocks the next check.</p>
        <div className="bl-demo-stage">
          {toasts.map((t, i) => {
            const shown = step >= i + 1;
            const depth = Math.max(0, Math.min(step, 3) - 1 - i);
            return <div key={t} className="bl-toast" style={{ top: 34 + depth * 16, opacity: shown ? 1 - depth * .22 : 0, transform: `translateX(-50%) translateY(${shown ? 0 : 34}px) scale(${1 - depth * .05})`, zIndex: 3 - depth }}>{t}</div>;
          })}
        </div>
      </div>
      <div className="bl-card bl-reveal rv" style={{ ['--d' as string]: '.12s' }}>
        <h3>Mistakes are fixable</h3><p>Rows fold away, audit keeps the entry, Undo restores the exact record.</p>
        <div className="bl-demo-stage" style={{ display: 'block' }}>
          <div className="bl-del-row"><span>Benches &amp; boards</span><span className="as-pill as-ok">Done</span></div>
          <div className="bl-del-row" style={step >= 2 && step <= 3
            ? { height: 0, paddingTop: 0, paddingBottom: 0, marginBottom: 0, opacity: 0, transform: 'scaleY(.4)', borderWidth: 0 }
            : { height: 52 }}>
            <span>Old cleaning task</span><span className="as-pill as-bad">Delete</span>
          </div>
          <div className="bl-del-row"><span>Fridge seals</span><span className="as-pill as-due">Fri</span></div>
          <div style={{ textAlign: 'center', fontWeight: 800, opacity: step >= 2 && step <= 3 ? 1 : 0, transition: 'opacity .4s' }}>Deleted · <span style={{ color: 'var(--lime-d)' }}>Undo</span></div>
        </div>
      </div>
      <div className="bl-card bl-reveal rv" style={{ ['--d' as string]: '.24s' }} ref={checkRef}>
        <h3>Progress staff feel</h3><p>Every guided check lands with a drawn tick — staff feel the progress.</p>
        <div className="bl-demo-stage">
          <svg className={`bl-bigcheck${checkGo ? ' go' : ''}`} viewBox="0 0 120 120" role="img" aria-label="Drawn checkmark">
            <circle className="track" cx="60" cy="60" r="52" /><circle className="ring" cx="60" cy="60" r="52" /><path d="M38 62l16 16 30-34" />
          </svg>
        </div>
      </div>
    </div>
  );
}

const SCREENS: Record<string, ReactNode> = {
  today: (<><div className="as-card"><div className="as-row"><b>Opening checks</b><span className="as-pill as-due">2 due</span></div><p style={{ margin: '8px 0' }}>Guided, one check at a time.</p><div className="as-btn">Start shift</div></div>
    <div className="as-card as-row"><Check /><span style={{ flex: 1 }}>Handwash &amp; sanitiser</span><b>7:02am</b></div>
    <div className="as-card as-row"><Check /><span style={{ flex: 1 }}>Milk fridge 3.2°C</span><b>7:04am</b></div>
    <Row l="Verifier readiness" r="33 · fix list" /></>),
  temps: (<div className="as-grid">
    {[['Milk fridge', '3.2°C', 'as-ok', 'In range'], ['Food fridge', '4.1°C', 'as-ok', 'In range'], ['Freezer', '−18.4°C', 'as-ok', 'In range'], ['Cabinet', '6.8°C', 'as-due', 'Check again']].map(([n, t, p, s]) => (
      <div className="as-card" key={n}><div>{n}</div><div className="as-temp">{t}</div><span className={`as-pill ${p}`}>{s}</span></div>))}
    <div className="as-card" style={{ gridColumn: '1/-1' }}>🎙 “Milk fridge three point two” — voice entry, confirm before save.</div></div>),
  receiving: (<><Row l="Bidfood delivery" r="Expected today" pill="as-due" />
    <div className="as-card"><b>Chicken breast 5kg</b><div className="as-row" style={{ marginTop: 8 }}><span>Temp on arrival</span><b>3.8°C</b></div>
      <div className="as-row" style={{ marginTop: 8 }}><span className="as-pill as-ok">Accept</span><span className="as-pill as-bad">Reject</span></div></div>
    <div className="as-card"><b>Milk 12 × 2L</b><div className="as-row" style={{ marginTop: 8 }}><span>Use-by checked</span><Check /></div></div>
    <Row l="Corrective action if warm" r="Logged + PIN" /></>),
  cleaning: (<><Row l="Benches &amp; boards" r="Done 9:15am" /><Row l="Coffee machine backflush" r="Due" pill="as-due" />
    <Row l="Fridge seals" r="Weekly · Fri" pill="as-due" /><div className="as-card">Missed task? Kaio nudges before it becomes a verifier finding.</div></>),
  corrective: (<><div className="as-card"><b>Cabinet at 6.8°C</b><p style={{ margin: '8px 0' }}>Action: moved food, called technician, rechecked 4.3°C at 11:20am.</p><span className="as-pill as-ok">Signed · PIN</span></div>
    <Row l="Follow-up recheck" r="Done" /></>),
  diary: (<><div className="as-card"><b>Daily diary</b><p style={{ margin: '8px 0' }}>“Busy lunch, new staff shadowed opening. Supplier late, temps fine.”</p></div>
    <Row l="Sickness log" r="Nobody away" /><Row l="Complaints" r="None today" /></>),
  ask: (<><div className="as-card"><b>Ask Kaio</b><p style={{ margin: '8px 0' }}>“Does the satay wrap contain nuts?”</p>
    <p style={{ margin: 0 }}><b>Yes — peanut in the sauce.</b> Approved by manager. For severe allergy, check with kitchen.</p></div>
    <Row l="Customer QR menu" r="Signed link" /><Row l="Allergen matrix" r="2 approved in demo" /></>),
  verifier: (<><div className="as-ring"><i>33</i></div><div style={{ textAlign: 'center', fontWeight: 800 }}>Verifier readiness</div>
    <Row l="Share link / QR" r="Self-reported" pill="as-due" /><Row l="Verification pack PDF" r="Ready" />
    <div className="as-card">Fix list: 2 cleaning gaps, 1 expiring certificate.</div></>),
  training: (<><Row l="Food safety basics quiz" r="Passed" /><Row l="Allergen awareness" r="Passed" />
    <Row l="Work Ready badge" r="Earned" /><div className="as-card">Short quizzes staff actually finish — records kept per person.</div></>),
  pin: (<><div className="as-card" style={{ textAlign: 'center' }}><div style={{ fontSize: 34, letterSpacing: 8 }}>●●●●</div><b>Sign off with your PIN</b>
    <p style={{ margin: '8px 0 0' }}>Every sign-off named, timed, audited. Lockouts after wrong tries.</p></div>
    <Row l="Audit trail" r="Who · what · when" /></>),
  alerts: (<><Row l="Food handler cert" r="Expires in 21 days" pill="as-due" /><Row l="Milk use-by" r="Tomorrow" pill="as-due" />
    <Row l="Closed days" r="Mon–Tue set" /><div className="as-card">Closed days don’t count as missed checks.</div></>),
  offline: (<><div className="as-card"><b>Works offline</b><p style={{ margin: '8px 0' }}>Installed on the café phone. No signal, no problem — records stay on device.</p></div>
    <Row l="Backup download" r="PIN-gated" /><Row l="Restore preview" r="Before it applies" /></>),
  setup: (<><div className="as-card"><b>Setup wizard</b><p style={{ margin: '8px 0' }}>Café type → fridges → checks generated for your menu and hours.</p></div>
    <Row l="Templates" r="Café · Bakery · Takeaway" /></>),
};

const FEATURES: { tag: string; title: string; problem: string; body: string; points: string[]; screen: string; soon?: boolean }[] = [
  { tag: 'Guided checks', problem: 'Paper checklists get skipped on busy mornings — and nobody can prove what was done.', title: 'Opening & closing, one check at a time', body: 'Staff never face a wall of forms. Kaio walks them fridge by fridge, task by task, with a satisfying tick when each check lands.', points: ['Start shift button, guided flow', 'No manual navigation to get lost in', 'Missed-check reminders'], screen: 'guided' },
  { tag: 'Temperatures', problem: 'Temps scribbled from memory at closing time. One warm fridge, no evidence, real risk.', title: 'Fridge & freezer temps in seconds', body: 'A chiller grid built for busy mornings — tap, type or just say the temperature out loud.', points: ['Voice entry with confirm-before-save', 'Out-of-range warnings + trend alerts', 'Backfills need a reason and a PIN'], screen: 'temps' },
  { tag: 'Receiving deliveries', problem: 'Warm chicken accepted at the door, no temp recorded, no one to call when it goes wrong.', title: 'Deliveries checked at the door', body: 'Expected orders become item-by-item receiving: temperature on arrival, use-by dates, accept or reject — with a corrective action logged if anything arrives warm.', points: ['Supplier orders, incl. Bidfood import', 'Temp on arrival per item', 'Accept / reject with reason + PIN'], screen: 'receiving' },
  { tag: 'Cleaning', problem: '“I thought you did it.” Cleaning falls between shifts and verifiers find the gaps.', title: 'Cleaning schedule that keeps itself', body: 'Daily, weekly and monthly tasks generated for your café, ticked off as you go.', points: ['Due / overdue at a glance', 'Undo for accidental deletes', 'Audit entry on every change'], screen: 'cleaning' },
  { tag: 'Corrective actions', problem: 'A fridge runs warm, food moves — but nothing is written down, so it looks like nothing happened.', title: 'When something’s wrong, prove you fixed it', body: 'Out-of-range temp? Kaio prompts the action, the recheck and the sign-off — the exact chain a verifier wants to see.', points: ['Action + recheck workflow', 'PIN-signed, time-stamped', 'Linked to the original reading'], screen: 'corrective' },
  { tag: 'Daily diary', problem: 'Notebooks get lost, pages go missing, and the day’s story vanishes before verification.', title: 'The day, written down', body: 'Diary notes, sickness log and complaints in one place — no more hunting through notebooks.', points: ['Diary, sickness, complaints, incidents', 'Searchable history', 'Included in the verifier pack'], screen: 'diary' },
  { tag: 'Ask Kaio · Allergens', problem: 'Staff guess on allergens under pressure. One wrong answer can seriously harm a customer.', title: 'Allergen answers staff can trust', body: 'Owner-approved allergen profiles power Ask Kaio for staff and a signed customer QR menu. Severe allergy? Kaio always says check with the kitchen.', points: ['Allergen register + matrix', 'Signed QR — tamper-evident: altered links fail verification', 'Never guarantees allergen-free'], screen: 'ask' },
  { tag: 'Verifier ready', problem: 'Verification day arrives and records are scattered across paper, phones and memory.', title: 'Walk into verification day calm', body: 'A live readiness score with a fix list, a share link/QR for your verifier, and a full verification pack PDF.', points: ['Score + fix list, always current', 'Signed share link, labelled self-reported', 'Full-detail pack export'], screen: 'verifier' },
  { tag: 'Training', problem: 'Training happens verbally, records don’t exist, certificates quietly expire.', title: 'Staff training that sticks', body: 'Short quizzes and a Work Ready badge, with per-person records for your food control plan.', points: ['Food safety + allergen quizzes', 'Work Ready badge', 'Expiry alerts for certificates'], screen: 'training' },
  { tag: 'PIN & audit', problem: 'Shared logins and unsigned sheets — nobody is accountable for any check.', title: 'Every sign-off has a name on it', body: 'Personal PINs, lockouts after wrong tries, and an audit trail of who did what, when. Deleted staff lose their PIN instantly.', points: ['Named sign-offs, session lock', 'Tamper-evident audit trail', 'Manager-gated backup & restore'], screen: 'pin' },
  { tag: 'Alerts & closed days', problem: 'Certificates expire, stock passes use-by, closed days look like missed checks.', title: 'Nothing quietly expires', body: 'Certificate, training and use-by alerts before they bite — and closed days never count as missed checks.', points: ['Expiry alerts', 'Closed-day handling', 'Retroactive closures need a reason'], screen: 'alerts' },
  { tag: 'Offline-first', problem: 'Cloud apps die with the café Wi-Fi — and charge monthly before you’ve proven value.', title: 'Free, offline, on your phone', body: 'Kaio installs as an app and works with no signal. Your records live only on this device until you export a backup — that device holds the sole copy, so back up off-device regularly to meet the 4-year record-keeping duty.', points: ['No account, no credit card to pilot', 'Offline PWA', 'Sole copy on device — export backups off-device'], screen: 'offline' },
  { tag: 'Setup', problem: 'Food safety software takes weekends to configure, so it never gets finished.', title: 'Set up in minutes, not weekends', body: 'Pick your café type, add your fridges, and Kaio generates the checks your food control plan needs.', points: ['Setup wizard', 'Templates for café, bakery, takeaway', 'Menu import for allergens'], screen: 'setup' },
];



/* Pinned scroll morph: iPhone -> tablet -> laptop -> all three together,
   with parallax tilt and staggered trio entrance. */
function MultiScreen() {
  const wrap = useRef<HTMLDivElement>(null);
  const reduced = reducedMotion();
  const [prog, setProg] = useState(reduced ? 1 : 0);
  const [narrow, setNarrow] = useState(() => typeof innerWidth !== 'undefined' && innerWidth < 700);
  const [tab, setTab] = useState(0);
  useEffect(() => {
    const onR = () => setNarrow(innerWidth < 700);
    addEventListener('resize', onR); onR();
    return () => removeEventListener('resize', onR);
  }, []);
  useEffect(() => {
    if (reduced) return;
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const el = wrap.current; if (!el) return;
      const r = el.getBoundingClientRect();
      setProg(Math.min(1, Math.max(0, -r.top / (r.height - innerHeight))));
    }); };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    return () => { removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, [reduced]);
  const phase = prog < .28 ? 0 : prog < .52 ? 1 : prog < .74 ? 2 : 3;
  const bounds = [0, .28, .52, .74, 1];
  const local = phase === 3 ? Math.min(1, (prog - .74) / .26) : (prog - bounds[phase]) / (bounds[phase + 1] - bounds[phase]);
  const ease = local * local * (3 - 2 * local);
  const dims = [[300, 540 / 955, 44], [380, 487 / 868, 22], [760, 630 / 462, 14]];
  const cur = dims[Math.min(phase, 2)];
  const prev = dims[Math.max(0, Math.min(phase, 2) - 1)];
  const mix = phase === 0 ? 0 : ease;
  const w = prev[0] + (cur[0] - prev[0]) * mix;
  const ratio = prev[1] + (cur[1] - prev[1]) * mix;
  const rad = prev[2] + (cur[2] - prev[2]) * mix;
  const tiltY = phase < 3 ? Math.sin(local * Math.PI) * 13 : 0;
  const lift = phase < 3 ? Math.sin(local * Math.PI) * -26 : 0;
  const displayPhase = phase === 3 ? 3 : phase === 0 ? 0 : mix < .5 ? phase - 1 : phase;
  const fade = Math.max(0, Math.min(1, (mix - .42) / .16));
  const caps = ['On the café phone', 'On the counter tablet', 'On the office laptop', 'Every screen, same Kaio'];
  const subs = ['Staff run guided checks where the work happens.', 'Bigger grid for temps and receiving at the pass.', 'Manager view: verifier pack, audit trail, reports.', 'Phone, tablet and laptop — one food safety system.'];
  const inner = (title: string, ar?: string) => (
    <img className="bl-shot" loading="lazy" decoding="async" style={ar ? { aspectRatio: ar } : undefined}
      src={title === 'Temps' ? shotTablet : title === 'Verify' ? shotLaptop : shotToday}
      alt={title === 'Temps' ? 'Kaio chiller grid on a tablet' : title === 'Verify' ? 'Kaio verifier pack on a laptop' : SHOTS.today.alt} />
  );
  const trioIn = (i: number) => {
    const p = Math.min(1, Math.max(0, ease * 1.9 - i * .14));
    const e = p * p * (3 - 2 * p);
    // Never fully blank mid-transition: devices start visible and settle in.
    return { transform: `translateY(${(1 - e) * 56}px) rotate(${(1 - e) * (i - 1) * 5}deg) scale(${.88 + e * .12})`, opacity: .85 + e * .15 };
  };
  if (narrow) {
    const tabs = ['Phone', 'Tablet', 'Laptop', 'Together'];
    return (
      <section className="bl-multi-mobile" aria-label="Kaio on phone, tablet and laptop">
        <div className="bl-cap">{caps[tab]}</div>
        <div className="bl-cap-sub">{subs[tab]}</div>
        <div className="bl-tabs" role="tablist" aria-label="Choose a screen">
          {tabs.map((t, i) => <button key={t} role="tab" aria-selected={tab === i} onClick={() => setTab(i)}>{t}</button>)}
        </div>
        {tab < 3 ? (
          <div className="bl-framewrap">
            <span className="bl-demo-pill">Demo data</span>
            <div className="bl-device" style={{ width: tab === 0 ? 'min(300px,84vw)' : tab === 1 ? 'min(380px,90vw)' : 'min(520px,94vw)', borderRadius: tab === 0 ? 38 : 22 }}>
              {inner(['Today', 'Temps', 'Verify'][tab], ['540/955', '487/868', '630/462'][tab])}
            </div>
            {tab === 2 && <div className="bl-laptop-base" aria-hidden />}
          </div>
        ) : (
          <div className="bl-framewrap" style={{ width: '100%' }}>
            <span className="bl-demo-pill">Demo data</span>
            <div className="bl-trio">
              <div style={{ width: 'min(150px,24vw)' }}><div className="bl-device" style={{ width: '100%', borderRadius: 22 }}>{inner('Today', '540/955')}</div><div className="bl-device-label">Phone</div></div>
              <div style={{ width: 'min(190px,30vw)' }}><div className="bl-device" style={{ width: '100%', borderRadius: 14, padding: 9 }}>{inner('Temps', '487/868')}</div><div className="bl-device-label">Tablet</div></div>
              <div style={{ width: 'min(430px,38vw)' }}><div className="bl-device" style={{ width: '100%', borderRadius: 10, padding: 8 }}>{inner('Verify', '630/462')}</div><div className="bl-laptop-base" aria-hidden /><div className="bl-device-label">Laptop</div></div>
            </div>
          </div>
        )}
      </section>
    );
  }
  return (
    <section className="bl-multi" ref={wrap} aria-label="Kaio on phone, tablet and laptop">
      <div className="bl-multi-sticky">
        <div className="bl-ghostword" data-plxx="0.18" style={{ top: 86 }} aria-hidden>EVERY SCREEN</div>
        <div className="bl-blob b1" data-plx="0.22" style={{ opacity: .55 }} />
        <div style={{ width: '100%', position: 'relative' }}>
          <div className="bl-cap" key={displayPhase}>{caps[displayPhase]}</div>
          <div className="bl-cap-sub">{subs[displayPhase]} <span className="bl-tag">Demo data</span></div>
          {phase < 3 ? (
            <div style={{ width: `min(${w}px,92vw,calc(58vh * ${ratio}))`, margin: '0 auto' }}>
              <div className="bl-device bl-morph" style={{ width: '100%', aspectRatio: String(ratio), borderRadius: rad, transform: `translateY(${lift}px) rotateY(${tiltY}deg) rotateX(${Math.sin(local * Math.PI) * 4}deg)` }}>
                <div style={{ opacity: 1, height: '100%' }}>{inner(['Today', 'Today', 'Temps'][phase])}</div>
                <div style={{ opacity: fade, height: '100%', transform: `scale(${1.015 - fade * .015})` }}>{inner(['Today', 'Temps', 'Verify'][phase])}</div>
              </div>
              <div className="bl-laptop-base" style={{ opacity: phase === 2 ? fade : 0 }} aria-hidden />
            </div>
          ) : (
            <div className="bl-trio">
              <div style={{ width: 'min(200px,23vw)', ...trioIn(0) }}><div className="bl-device" style={{ width: '100%', borderRadius: 26 }}>{inner('Today', '540/955')}</div><div className="bl-device-label">Phone</div></div>
              <div style={{ width: 'min(250px,28vw)', ...trioIn(1) }}><div className="bl-device" style={{ width: '100%', borderRadius: 16, padding: 10 }}>{inner('Temps', '487/868')}</div><div className="bl-device-label">Tablet</div></div>
              <div style={{ width: 'min(540px,38vw)', ...trioIn(2) }}>
                <div className="bl-device" style={{ width: '100%', borderRadius: 12, padding: 9 }}>{inner('Verify', '630/462')}</div>
                <div className="bl-laptop-base" aria-hidden /><div className="bl-device-label">Laptop</div>
              </div>
            </div>
          )}
          <div className="bl-dots-nav" aria-label="Multi-screen progress">{['Phone', 'Tablet', 'Laptop', 'Together'].map((label, i) => <button key={label} type="button" tabIndex={-1} aria-current={i === displayPhase}><i className={i === displayPhase ? 'on' : ''} />{label}</button>)}</div>
        </div>
      </div>
    </section>
  );
}

/* Feature mini-nav: sticky only inside the features wrapper (its parent),
   so it releases before roadmap/pricing instead of covering the page.
   Active theme + feature counter track scroll position. */
function FeatureMiniNav() {
  const themes = [['theme-daily', 'Daily checks'], ['theme-allergens', 'Allergens & evidence'], ['theme-people', 'Training & accountability'], ['theme-setup', 'Alerts, offline & setup']] as const;
  const [active, setActive] = useState('theme-daily');
  const [feat, setFeat] = useState(1);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const probe = innerHeight * .38;
      let curTheme = 'theme-daily'; let curFeat = 1;
      document.querySelectorAll<HTMLElement>('.bl-theme[id]').forEach((el) => { if (el.getBoundingClientRect().top <= probe) curTheme = el.id; });
      document.querySelectorAll<HTMLElement>('.bl-feat[data-feat]').forEach((el) => { if (el.getBoundingClientRect().top <= probe) curFeat = Number(el.dataset.feat); });
      setActive(curTheme); setFeat(curFeat);
    }); };
    addEventListener('scroll', onScroll, { passive: true }); onScroll();
    return () => { removeEventListener('scroll', onScroll); cancelAnimationFrame(raf); };
  }, []);
  return (
    <nav className="bl-mininav" aria-label="Feature themes">
      <span aria-live="polite">{String(feat).padStart(2, '0')} / {FEATURES.length}</span>
      {themes.map(([id, label]) => <a key={id} href={`#${id}`} aria-current={active === id}>{label}</a>)}
    </nav>
  );
}

export default function BetaLanding({ onEnterApp }: { onEnterApp: () => void }) {
  const [dark, setDark] = useState(() => loadStr(STORAGE_KEYS.theme) === 'dark');
  const [ink, setInk] = useState<{ x: number; y: number; c: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const phoneWrap = useRef<HTMLDivElement>(null);
  const mouse = useRef({ x: 0, y: 0 });
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => { const f = () => setScrolled(scrollY > 40); addEventListener('scroll', f, { passive: true }); f(); return () => removeEventListener('scroll', f); }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    saveStr(STORAGE_KEYS.theme, dark ? 'dark' : 'light');
  }, [dark]);

  /* Scroll engine: progress bar, parallax layers (data-plx vertical,
     data-plxx horizontal ghost words), hero phone scroll-tilt, reveals. */
  useEffect(() => {
    const el = root.current; if (!el) return;
    const reveals = el.querySelectorAll('.bl-reveal');
    const io = 'IntersectionObserver' in window && !reducedMotion()
      ? new IntersectionObserver((es) => es.forEach((e) => e.isIntersecting && e.target.classList.add('in')), { threshold: .08, rootMargin: '0px 0px -6% 0px' })
      : null;
    reveals.forEach((r) => {
      if (io && r.getBoundingClientRect().top > innerHeight * .92) { r.classList.add('pre'); io.observe(r); }
      else r.classList.add('in');
    });
    const fallback = setTimeout(() => reveals.forEach((r) => r.classList.add('in')), 2600);
    if (reducedMotion()) return () => { io?.disconnect(); clearTimeout(fallback); };

    const plx = Array.from(el.querySelectorAll<HTMLElement>('[data-plx],[data-plxx]'));
    const bar = el.querySelector<HTMLElement>('.bl-progress');
    let raf = 0;
    const frame = () => {
      const vh = innerHeight;
      const max = document.documentElement.scrollHeight - vh;
      if (bar) bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
      for (const n of plx) {
        const r = n.getBoundingClientRect();
        if (r.bottom < -240 || r.top > vh + 240) continue;
        const off = r.top + r.height / 2 - vh / 2;
        const sy = Number(n.dataset.plx ?? 0), sx = Number(n.dataset.plxx ?? 0);
        n.style.transform = `translate3d(${(-off * sx).toFixed(1)}px,${(-off * sy).toFixed(1)}px,0)`;
      }
      const pw = phoneWrap.current;
      if (pw) {
        const heroP = Math.min(1, Math.max(0, scrollY / (vh * .9)));
        pw.style.transform = `rotateY(${mouse.current.x * 17 + heroP * -13}deg) rotateX(${-mouse.current.y * 12 + heroP * 7}deg) translateY(${heroP * 46}px)`;
      }
    };
    const onScroll = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(frame); };
    addEventListener('scroll', onScroll, { passive: true });
    addEventListener('resize', onScroll);
    frame();
    return () => { io?.disconnect(); clearTimeout(fallback); removeEventListener('scroll', onScroll); removeEventListener('resize', onScroll); cancelAnimationFrame(raf); };
  }, []);

  /* Spotlight cards + magnetic buttons (pointer only, transform-only). */
  useEffect(() => {
    const el = root.current; if (!el || reducedMotion()) return;
    const onMove = (e: PointerEvent) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('.bl-card');
      if (card) {
        const r = card.getBoundingClientRect();
        card.style.setProperty('--mx', `${e.clientX - r.left}px`);
        card.style.setProperty('--my', `${e.clientY - r.top}px`);
      }
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.bl-btn');
      if (btn) {
        const r = btn.getBoundingClientRect();
        btn.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .16}px,${(e.clientY - r.top - r.height / 2) * .28}px)`;
      }
    };
    const onOut = (e: PointerEvent) => {
      const btn = (e.target as HTMLElement).closest<HTMLElement>('.bl-btn');
      if (btn) btn.style.transform = '';
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerout', onOut);
    return () => { el.removeEventListener('pointermove', onMove); el.removeEventListener('pointerout', onOut); };
  }, []);

  const tilt = (e: React.MouseEvent) => {
    const r = stage.current?.getBoundingClientRect();
    if (!r || reducedMotion()) return;
    mouse.current = { x: (e.clientX - r.left) / r.width - .5, y: (e.clientY - r.top) / r.height - .5 };
    dispatchEvent(new Event('scroll'));
  };
  const toggle = (e: React.MouseEvent<HTMLButtonElement>) => {
    setInk({ x: e.clientX, y: e.clientY, c: dark ? '#fbfbf7' : '#0a0d09' });
    setTimeout(() => { setDark(!dark); setInk(null); }, 320);
  };
  const words = ['Food', 'safety,', 'done', 'in'];

  return (
    <div className={`bl${dark ? ' dark' : ''}`} ref={root}>
      <style>{CSS}</style>
      <div className="bl-progress" aria-hidden />
      {ink && <span className="bl-ink" style={{ left: ink.x, top: ink.y, width: 12, height: 12, background: ink.c }} />}
      <header className={`bl-nav${scrolled ? ' compact' : ''}`}>
        <img src={dark ? KAIO_WEBSITE_LOGO_DARK : KAIO_WEBSITE_LOGO} alt="Kaio" />
        <nav>
          <a href="#features">Features</a><a href="#pricing">Pricing</a><a href="#soon">Coming soon</a>
          <button className="bl-icon" onClick={toggle} aria-label="Toggle dark mode">{dark ? '☀' : '☾'}</button>
          <button className="bl-btn" onClick={onEnterApp}>Start free pilot</button>
        </nav>
      </header>

      <section className="bl-hero">
        <div className="bl-dots" data-plx="0.12" aria-hidden />
        <div className="bl-blob b1" data-plx="0.3" aria-hidden />
        <div className="bl-blob b2" data-plx="-0.18" aria-hidden />
        <div className="bl-blob b3" data-plx="0.45" aria-hidden />
        <div className="bl-ghostword" data-plxx="0.5" style={{ top: '4%', right: '-6%', opacity: .55 }} aria-hidden>KAIO</div>
        <div data-plx="-0.06">
          <span className="bl-eyebrow">NZ cafés</span>
          <h1>
            {words.map((w, i) => (
              <span className="bl-word" key={w}><span style={{ ['--i' as string]: i }}>{w}&nbsp;</span></span>
            ))}
            <span className="bl-word"><span style={{ ['--i' as string]: 2 }}><em className="kaio-grad-word">taps.</em></span></span>
          </h1>
          <p className="sub">Guided daily checks your staff actually finish — temps, cleaning, deliveries, allergens, verifier evidence. Free, offline, on the café phone.</p>
          <div className="bl-hero-cta">
            <button className="bl-btn" onClick={onEnterApp}>Start free pilot</button>
          </div>
          <p className="bl-trustline">Pilot records stay on your device — the sole copy until you export a backup off-device · screenshots below use labelled demo café data · this page loads the Inter font from Google Fonts (your IP address and browser details go to Google; your records do not) · <a href="mailto:hello@kaio.app?subject=Kaio%20privacy">privacy questions</a></p><div className="bl-ticks"><span>✓ NZ$0 pilot</span><span>✓ Works offline</span><span>✓ PIN sign-off</span><span>✓ Verifier pack</span></div>
        </div>
        <div className="bl-stage" ref={stage} onMouseMove={tilt} onMouseLeave={() => { mouse.current = { x: 0, y: 0 }; dispatchEvent(new Event('scroll')); }}>
          <div ref={phoneWrap} style={{ transformStyle: 'preserve-3d', willChange: 'transform' }}>
            <ShotPhone shot={SHOTS.today} eager />
          </div>
          <div className="bl-float f1" data-plx="0.16" style={{ left: '-1%', top: 26 }}><div className="bl-float-in">🧊 Milk fridge <b>3.1°C</b> · in range</div></div>
          <div className="bl-float f2" data-plx="-0.14" style={{ right: '-1%', top: 150 }}><div className="bl-float-in" style={{ animationDelay: '1.1s' }}>Verifier readiness <b>score + fix list</b></div></div>
          <div className="bl-float f3" data-plx="0.22" style={{ left: '-3%', bottom: 6 }}><div className="bl-float-in" style={{ animationDelay: '2s' }}>📦 Bidfood delivery · check temps</div></div>
          <div className="bl-float f4" data-plx="-0.2" style={{ right: '-2%', bottom: 86 }}><div className="bl-float-in" style={{ animationDelay: '.6s' }}>✓ Opening checks <b>done 7:04am</b></div></div>
        </div>
        <div className="bl-cue" aria-hidden>Scroll ↓</div>
      </section>

      <div className="bl-marquee" aria-hidden>
        <div className="bl-marquee-track">
          {[0, 1].map((n) => (
            <span key={n}>Guided checks <i>✦</i> Temps <i>✦</i> Deliveries <i>✦</i> Cleaning <i>✦</i> Allergens <i>✦</i> Verifier ready <i>✦</i> Training <i>✦</i> PIN &amp; audit <i>✦</i> Offline <i>✦</i> NZ$0 pilot <i>✦</i></span>
          ))}
        </div>
      </div>

      <section className="bl-sec alt bl-reveal rv">
        <div className="bl-ghostword" data-plxx="-0.45" style={{ top: 8, right: '-6%' }} aria-hidden>WHY KAIO</div>
        <span className="bl-tag">Why Kaio</span>
        <h2>Built in a real café, for <span className="u">independent cafés</span></h2>
        <p className="bl-lead">Some established tools charge a monthly fee before you’ve proven value. Kaio starts free, guides staff one check at a time, and answers allergen questions from your own approved menu.</p>
        <div className="bl-grid">
          {[['Guided, not forms', 'One check at a time, fridge by fridge — new staff get it on day one.'],
            ['Evidence, not memory', 'PIN sign-offs and an audit trail a verifier can follow.'],
            ['Honest by design', 'Self-reported labels, signed QR menus, no “MPI approved” claims.'],
            ['Yours, on your device', 'Offline-first, no account to pilot, backup you control.']].map(([t, b], i) => (
            <div className="bl-card bl-reveal rv-z" key={t} style={{ ['--d' as string]: `${i * .12}s` }}><h3>{t}</h3><p>{b}</p></div>))}
        </div>
        <MicroDemos />
      </section>

      <section className="bl-stats" aria-label="Kaio at a glance">
        <div className="bl-ghostword" data-plxx="0.4" style={{ top: -18, left: '-2%', WebkitTextStrokeColor: 'rgba(163,230,53,.35)' }} aria-hidden>AT A GLANCE</div>
        <div className="bl-stat bl-reveal rv-z"><b><Odometer value={4} suffix=" yrs" /></b><span>you must keep records — Kaio alone does not guarantee retention; export backups off-device</span></div>
        <div className="bl-stat bl-reveal rv-z" style={{ ['--d' as string]: '.12s' }}><b><Odometer value={FEATURES.length} /></b><span>features, problem → solution below</span></div>
        <div className="bl-stat bl-reveal rv-z" style={{ ['--d' as string]: '.24s' }}><b>NZ$<Odometer value={0} /></b><span>to pilot — no card, no account</span></div>
        <div className="bl-stat bl-reveal rv-z" style={{ ['--d' as string]: '.36s' }}><b><Odometer value={1} /></b><span>device holds the only copy until you export a backup — a lost phone or cleared browser can lose records</span></div>
      </section>

      <section className="bl-sec bl-reveal rv" id="features">
        <div className="bl-ghostword" data-plxx="0.5" style={{ top: 4, left: '-3%' }} aria-hidden>FEATURES</div>
        <span className="bl-tag">Every feature</span>
        <h2>Everything Kaio does, <span className="u">feature by feature</span></h2>
        <p className="bl-lead">Real screenshots from the Kaio app below, shown with demo café data. Every feature: the problem first, then the Kaio solution.</p>
      </section>

      <div className="bl-features-wrap">
      <FeatureMiniNav />
      {FEATURES.map((f, i) => (<Fragment key={f.tag}>
        {i === 0 && <div className="bl-theme" id="theme-daily"><span className="bl-tag">Theme 1 of 4</span><h2>Daily checks</h2><p>The work that happens every shift — guided, timed and signed.</p></div>}
        {i === 6 && <div className="bl-theme alt-theme" id="theme-allergens"><span className="bl-tag">Theme 2 of 4</span><h2>Allergens &amp; evidence</h2><p>Answers customers can trust, and proof a verifier can follow.</p></div>}
        {i === 8 && <div className="bl-theme" id="theme-people"><span className="bl-tag">Theme 3 of 4</span><h2>Training &amp; accountability</h2><p>People trained, sign-offs named, nothing anonymous.</p></div>}
        {i === 10 && <div className="bl-theme alt-theme" id="theme-setup"><span className="bl-tag">Theme 4 of 4</span><h2>Alerts, offline &amp; setup</h2><p>Nothing quietly expires — and getting started takes minutes.</p></div>}
        <section key={f.tag} data-feat={i + 1} className={`bl-feat${i % 2 ? ' flip' : ''}${i >= 6 && i < 8 || i >= 10 ? ' group-alt' : ''}`}>
          <div className="bl-ghostword" data-plxx={i % 2 ? '-0.42' : '0.42'} style={{ top: 10, [i % 2 ? 'right' : 'left']: '-4%', fontSize: 'clamp(64px,11vw,150px)' }} aria-hidden>{f.tag.split(' ')[0].toUpperCase()}</div>
          <div className={`bl-copy bl-reveal ${i % 2 ? 'rv-r' : 'rv-l'}`}>
            <span className="bl-feat-num">{String(i+1).padStart(2,'0')} / {FEATURES.length}</span><span className="bl-tag">{f.tag}</span>
            <h3>{f.title}</h3>
            <div className="bl-prob"><b>The problem</b><p>{f.problem}</p></div>
            <div className="bl-sol"><b>The Kaio solution</b><p style={{ fontSize: 17 }}>{f.body}</p></div>
            <ul>{f.points.map((p) => <li key={p}>{p}</li>)}</ul>
          </div>
          <div className="bl-feat-phone">
            <div data-plx={i % 2 ? '0.1' : '-0.1'}>
              {SHOTS[f.screen]
                ? <ShotPhone shot={SHOTS[f.screen]} mini />
                : <Phone title={f.tag} mini>{SCREENS[f.screen]}</Phone>}
            </div>
            <div className="bl-demo">{SHOTS[f.screen] ? 'Real Kaio screenshot · demo café data' : 'Illustrated screen · demo data'}</div>
            <div style={{ textAlign: 'center' }}><span className="bl-callout">↗ {f.points[0]}</span></div>
          </div>
        </section>
      </Fragment>))}
      </div>

      <section className="bl-sec alt bl-reveal rv" id="soon">
        <div className="bl-ghostword" data-plxx="-0.45" style={{ top: 8, right: '-5%' }} aria-hidden>ROADMAP</div>
        <span className="bl-tag soon">Coming soon</span>
        <h2>On the roadmap — <span className="u">not live yet</span></h2>
        <div className="bl-grid">
          {[['Cloud sync & accounts', 'Same records on every device, real logins, hosted verifier links. Planned on Cloudflare.'],
            ['Hosted menu QR', 'Short links for big menus, updated the moment you approve a change.'],
            ['Bluetooth thermometers', 'Probe temps straight into Kaio, no typing.'],
            ['Multi-site & HQ', 'One view across cafés for owners and franchisors.']].map(([t, b], i) => (
            <div className="bl-card bl-reveal rv-z" key={t} style={{ ['--d' as string]: `${i * .12}s` }}><span className="bl-tag soon">Coming soon</span><h3>{t}</h3><p>{b}</p></div>))}
        </div>
      </section>

      <MultiScreen />

      <section className="bl-sec bl-reveal rv" id="pricing">
        <div className="bl-ghostword" data-plxx="0.45" style={{ top: 6, left: '-3%' }} aria-hidden>PRICING</div>
        <span className="bl-tag">Pricing</span>
        <h2>Free to pilot. <span className="u">Honest about what’s next.</span></h2>
        <div className="bl-price">
          <div className="bl-card bl-reveal rv-l"><h3>Pilot</h3><div className="bl-big"><span className="bl-price-unit">NZ$<Odometer value={0} /></span></div>
            <ul><li>Full on-device app, all {FEATURES.length} features</li><li>Works offline, no account</li><li>No credit card</li><li>Manual backup you control — sole copy stays on device until you export it off-device</li></ul>
            <button className="bl-btn" onClick={onEnterApp}>Start free pilot</button></div>
          <div className="bl-card bl-reveal rv-r"><span className="bl-tag soon">Planned</span><h3>Kaio Pro</h3><div className="bl-big"><span className="bl-price-unit">NZ$<Odometer value={39} /><small style={{ fontSize: 18 }}>/month</small></span></div>
            <ul><li>Cloud sync &amp; accounts (planned)</li><li>Hosted verifier &amp; menu links (planned)</li><li>Multi-device records (planned)</li><li>Not available yet — pilot stays free</li></ul>
            <a href="mailto:hello@kaio.app?subject=Notify%20me%20about%20Kaio%20Pro"><button className="bl-btn bl-ghost">Notify me about Pro</button></a></div>
        </div>
      </section>

      <section className="bl-sec bl-cta">
        <div className="bl-blob b3" data-plx="0.3" style={{ left: '42%', top: -90 }} aria-hidden />
        <img src={dark ? KAIO_WEBSITE_LOGO_DARK : KAIO_WEBSITE_LOGO} alt="Kaio" style={{ height: 58, position: 'relative' }} />
        <h2>Tomorrow’s opening checks, <span className="u">handled.</span></h2>
        <button className="bl-btn" onClick={onEnterApp}>Start free pilot</button><p style={{ marginTop: 16, fontWeight: 700 }}>No card · no account · works offline</p>
      </section>

      <footer className="bl-foot">
        <img src={dark ? KAIO_WEBSITE_LOGO_DARK : KAIO_WEBSITE_LOGO} alt="Kaio" style={{ height: 34 }} />
        <div className="bl-foot-links"><a href="mailto:hello@kaio.app">Contact</a><a href="mailto:hello@kaio.app?subject=Kaio%20privacy%20draft">Privacy (draft — ask us)</a><a href="mailto:hello@kaio.app?subject=Kaio%20pilot%20terms%20draft">Pilot terms (draft — ask us)</a></div>
        <p style={{ maxWidth: 640 }}>Records must be kept for at least 4 years, and on the pilot this device holds the sole copy until you export a backup off-device — Kaio does not guarantee retention if the phone is lost or browser storage is cleared. This page loads the Inter font from Google Fonts, so your IP address and browser details are sent to Google; your food-safety records are not. Kaio helps cafés run their food control plan. It is not affiliated with or approved by MPI, and allergen answers never guarantee a dish is allergen-free — always check with the kitchen for severe allergies.</p>
      </footer>
    </div>
  );
}
