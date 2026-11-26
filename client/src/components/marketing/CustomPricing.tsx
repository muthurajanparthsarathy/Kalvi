'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useStory } from './useStory';
import './custom-pricing.css';

// Full-module rates mirror the module manifests. Individual features have no contract rate.
const modules = [
  { name: 'Student LMS', rate: 120, perStudent: true, features: ['Courses & resources', 'Animation studio', 'Coding practice', 'Assessments & grading'] },
  { name: 'Placements', rate: 60, perStudent: true, features: ['Drives & offers', 'Student registration', 'Coding profiles', 'Skill-gap analysis'] },
  { name: 'Hall booking', rate: 18000, perStudent: false, features: ['Hall calendar', 'Booking approvals', 'Team duties', 'Readiness reports'] },
];
const platformFee = 50000;
const money = (value: number) => '₹' + Math.round(value).toLocaleString('en-IN');
const demo = [
  { group: 0, features: ['Courses & resources'] },
  { group: 0, features: ['Courses & resources', 'Animation studio'] },
  { group: 2, features: ['Courses & resources', 'Animation studio', 'Hall calendar'] },
  { group: 2, features: ['Courses & resources', 'Animation studio', 'Hall calendar', 'Booking approvals'] },
];

function PriceFigure({ amount }: { amount: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  const current = useRef(amount);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const from = current.current;
    if (from === amount || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      el.textContent = money(amount);
      current.current = amount;
      return;
    }
    const start = performance.now();
    let frame = 0;
    const draw = (now: number) => {
      const t = Math.min(1, (now - start) / 560);
      current.current = amount + (from - amount) * Math.pow(1 - t, 3);
      el.textContent = money(current.current);
      if (t < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [amount]);
  return <span ref={ref} aria-hidden="true">{money(current.current)}</span>;
}

export function CustomPricing() {
  const story = useStory(demo.length, 2000);
  const [picked, setPicked] = useState<string[] | null>(null);
  const [expanded, setExpanded] = useState<number | null>(null);
  const [size, setSize] = useState('500');
  const example = demo[story.step]!;
  const selected = picked ?? example.features;
  const open = expanded ?? example.group;
  const students = Number(size);
  const valid = Number.isInteger(students) && students > 0 && students <= 99999;
  const shares = modules.map(group => group.features.filter(f => selected.includes(f)).length);
  const amounts = modules.map((group, i) => group.rate * (group.perStudent ? students : 1) * shares[i]! / group.features.length);
  const total = platformFee + amounts.reduce((sum, value) => sum + value, 0);

  function takeControl(next = selected, group = open) {
    story.select(story.step);
    setPicked(next);
    setExpanded(group);
  }

  function replay() {
    setPicked(null);
    setExpanded(null);
    setSize('500');
    story.replay();
  }

  return <section className="kp-pricing" id="pricing" aria-labelledby="kp-title">
    <div className="k-container">
      <header className="kp-heading">
        <span className="k-eyebrow">CUSTOM PRICING</span>
        <h2 id="kp-title">Build your <em>campus plan.</em></h2>
        <p>Choose the features your college needs and see the annual estimate change.</p>
      </header>
      <div className="kp-layout" ref={story.ref}>
        <div className="kp-builder">
          <div className="kp-mobile-total" aria-hidden="true">
            <span>Annual estimate</span><b>{valid ? <PriceFigure amount={total} /> : '—'}</b>
          </div>
          <div className="kp-quantity">
            <label htmlFor="kp-students">Number of students</label>
            <input type="number" id="kp-students" inputMode="numeric" min={1} max={99999} step={1} value={size}
              aria-invalid={!valid} aria-describedby={!valid ? 'kp-size-help' : undefined}
              onFocus={() => takeControl()} onChange={event => { takeControl(); setSize(event.target.value); }} />
          </div>
          {!valid && <p id="kp-size-help">Enter a whole number from 1 to 99,999.</p>}
          {modules.map((group, i) => <div className="kp-group" key={group.name}>
            <button type="button" className="kp-group-heading" aria-expanded={open === i} aria-controls={`kp-group-${i}`}
              onClick={() => takeControl(selected, open === i ? -1 : i)}>
              <span>{group.name}</span><small>{shares[i]} / {group.features.length}</small><i aria-hidden="true">{open === i ? '−' : '+'}</i>
            </button>
            <div hidden={open !== i} id={`kp-group-${i}`}>
              <div className="kp-base"><span>Full module · {money(group.rate)} / {group.perStudent ? 'student / year' : 'year'}</span>
                <button type="button" onClick={() => takeControl(shares[i] === group.features.length
                  ? selected.filter(f => !group.features.includes(f))
                  : [...new Set([...selected, ...group.features])], i)}>
                  {shares[i] === group.features.length ? 'Clear group' : 'Select all'}
                </button>
              </div>
              <fieldset className="kp-options" aria-label={`${group.name} features`}>
                {group.features.map(feature => <label key={feature}>
                  <input type="checkbox" checked={selected.includes(feature)} onChange={event => takeControl(
                    event.target.checked ? [...selected, feature] : selected.filter(f => f !== feature), i
                  )} />
                  <span>{feature}</span>
                </label>)}
              </fieldset>
            </div>
          </div>)}
          <button type="button" className="kp-demo" onClick={story.playing ? () => takeControl() : replay}>
            <span aria-hidden="true">{story.playing ? 'Ⅱ' : '↻'}</span> {story.playing ? 'Pause example' : 'Replay sample plan'}
          </button>
        </div>
        <aside className="kp-estimate" aria-label="Custom pricing estimate">
          <div className="kp-receipt-head"><span>kalvi.</span><small>PLAN ESTIMATE</small></div>
          <p>Annual estimate</p>
          <div className="kp-total">{valid ? <PriceFigure amount={total} /> : '—'}</div>
          <span className="kp-tax">Indian rupees · GST extra</span>
          <dl>
            <div><dt>Campus platform fee</dt><dd>{money(platformFee)}</dd></div>
            {modules.map((group, i) => <div key={group.name}><dt>{group.name} <small>({shares[i]}/{group.features.length})</small></dt>
              <dd>{valid || !group.perStudent || !shares[i] ? money(amounts[i]!) : '—'}</dd>
            </div>)}
          </dl>
          <span className="kp-announcement" role="status">{valid ? `${selected.length} feature group${selected.length === 1 ? '' : 's'}, ${students} student${students === 1 ? '' : 's'}. Annual estimate ${money(total)} before GST.` : 'Enter a valid student count to calculate the annual estimate.'}</span>
          <p className="kp-terms">Illustrative estimate. Each feature group represents one quarter of its module’s catalog rate. Your college’s final quote is confirmed separately.</p>
          <Link href="/sign-in" className="kp-login">Login to Kalvi <span aria-hidden="true">↗</span></Link>
        </aside>
      </div>
    </div>
  </section>;
}
