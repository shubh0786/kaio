import { applyDesign, type KaioDesign } from '../lib/design';

function Phone({ design, label }: { design: KaioDesign; label: string }) {
  const go = () => { applyDesign(design); window.location.hash = '#/app/today'; window.location.reload(); };
  return (
    <section className={`dc-phone dc-${design}`} aria-label={label}>
      <header><strong>{label}</strong><span>{design === 'new' ? 'White · black · lime' : 'Teal · navy · sun'}</span></header>
      <div className="dc-screen">
        <p className="dc-eyebrow">MAJESTIC — WHANGAPARAOA</p>
        <h2>Food safety, sorted.</h2>
        <div className="dc-score"><b>92</b><span>Verifier score<br/>/ 100</span></div>
        <button className="dc-primary">Start guided checks</button>
        {['Morning fridge round','Prep Fridge  3.2°C','Milk Fridge  4.1°C','Cleaning — benches'].map((t,i)=>(
          <div className="dc-row" key={t}><span className={i<3?'dc-tick done':'dc-tick'}>{i<3?'✓':'○'}</span>{t}</div>
        ))}
        <div className="dc-ask">✦ Ask Kaio — “gluten free options?”</div>
        <nav><span className="on">Today</span><span>Records</span><span>Verify</span><span>Settings</span></nav>
      </div>
      <button className="dc-use" onClick={go}>{design==='new'?'Use new design in app':'Keep old design'}</button>
    </section>
  );
}
export default function DesignCompare() {
  return (
    <main className="dc-wrap">
      <h1>Compare designs</h1>
      <p>Same Today screen, both designs. Swipe sideways on phone. Nothing changes until you tap “Use” — old stays default, and you can revert in one tap in the app.</p>
      <div className="dc-grid"><Phone design="old" label="Old design"/><Phone design="new" label="New website design"/></div>
      <a href="#/app/today">← Back to app (old design)</a>
    </main>
  );
}
