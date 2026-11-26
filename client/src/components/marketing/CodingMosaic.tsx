'use client';

import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { CODING_META, CODING_PLATFORMS, type CodingPlatform } from '@/lib/coding';
import './coding-mosaic.css';

type ProfileSample = {
  metric: string;
  unit: string;
  description: string;
  details: string[];
};

const samples: Record<CodingPlatform, ProfileSample> = {
  leetcode: {
    metric: '128', unit: 'problems solved',
    description: 'See which difficulty levels a student has practised.',
    details: ['64 easy', '48 medium', '16 hard'],
  },
  codeforces: {
    metric: '1,462', unit: 'contest rating',
    description: 'Follow a student’s contest history and best rating.',
    details: ['Specialist', 'Peak rating 1,510', '12 contests'],
  },
  codechef: {
    metric: '1,650', unit: 'contest rating',
    description: 'Read the student’s current rating alongside their CodeChef stars.',
    details: ['3 stars', 'Peak rating 1,712', '9 contests'],
  },
  hackerrank: {
    metric: '5', unit: 'skill badges',
    description: 'Explore the badge tracks behind a student’s HackerRank practice.',
    details: ['Top badge: Python', '4 stars on Python'],
  },
  codewars: {
    metric: '4 kyu', unit: 'overall rank',
    description: 'See the rank, completed kata and languages on a Codewars profile.',
    details: ['86 kata completed', 'Python', 'JavaScript'],
  },
  gfg: {
    metric: '210', unit: 'problems solved',
    description: 'Explore solved problems across the platform’s five difficulty levels.',
    details: ['20 school', '38 basic', '70 easy', '62 medium', '20 hard'],
  },
};

function ProfileGraphic({ platform }: { platform: CodingPlatform }) {
  switch (platform) {
    case 'leetcode':
      return <span className="km-dial"><i /><b>{'</>'}</b></span>;
    case 'codeforces':
      return <span className="km-bars">{[22, 34, 28, 45, 38, 60, 46, 68, 62, 81, 95, 86].map((height, i) =>
        <i key={i} style={{ height: height + '%', '--bar-index': i } as CSSProperties} />
      )}</span>;
    case 'codechef':
      return <span className="km-stars"><i>★</i><i>★</i><i>★</i></span>;
    case 'hackerrank':
      return <span className="km-badges"><i>Py</i><i>SQL</i></span>;
    case 'codewars':
      return <span className="km-kata"><i /><i /><i /><i /></span>;
    case 'gfg':
      return <span className="km-levels">{[20, 38, 70, 62, 20].map((n, i) =>
        <i key={i}><b style={{ width: n / 70 * 100 + '%' }} /></i>
      )}</span>;
  }
}

function SampleDetails({ platform }: { platform: CodingPlatform }) {
  return <>
    <span className="km-description">{samples[platform].description}</span>
    <span className="km-facts">{samples[platform].details.map(detail => <span key={detail}>{detail}</span>)}</span>
  </>;
}

export function CodingProfilesJourney() {
  const [selected, setSelected] = useState<CodingPlatform>('leetcode');
  const tiles = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const grid = tiles.current;
    if (!grid || !('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        (entry.target as HTMLElement).dataset.revealed = 'true';
        observer.unobserve(entry.target);
      }
    }, { threshold: 0.18 });
    for (const tile of grid.children) observer.observe(tile);
    return () => observer.disconnect();
  }, []);

  return <section className="kj-section kj-integrations km-section" id="coding-integrations" aria-labelledby="km-title">
    <div className="k-container">
      <header className="km-intro">
        <div>
          <span className="kj-label">CODING PLATFORM INTEGRATIONS</span>
          <h2 id="km-title">Six platforms.<br /><em>One coding profile.</em></h2>
        </div>
        <p>Follow a student’s practice from their first solved problem to their latest contest. Select a platform to explore this sample profile.</p>
      </header>
      <div ref={tiles} className="km-grid" role="group" aria-label="Select a coding platform to explore its sample metrics">
        {CODING_PLATFORMS.map((id, index) => {
          const platform = CODING_META[id];
          const sample = samples[id];
          return <button key={id} type="button" className="km-tile" data-platform={id}
            aria-pressed={selected === id} aria-label={`Explore ${platform.name}, ${sample.metric} ${sample.unit}`}
            onClick={() => setSelected(id)} style={{ '--tile-order': index % 3 } as CSSProperties}>
            <span className="km-tile-top"><strong>{platform.name}</strong><span className="km-choice" aria-hidden="true">{selected === id ? '✓' : '+'}</span></span>
            <span className="km-tile-body"><span className="km-number"><b>{sample.metric}</b><small>{sample.unit}</small></span>
              <span aria-hidden="true" className="km-art"><ProfileGraphic platform={id} /></span>
            </span>
            {selected === id && <span className="km-inline-detail"><SampleDetails platform={id} /></span>}
          </button>;
        })}
      </div>
      <div className="km-reader" aria-live="polite" aria-atomic="true" data-platform={selected}>
        <span className="km-avatar" aria-hidden="true">{CODING_META[selected].short}</span>
        <div key={selected}><h3>{CODING_META[selected].name} profile</h3><SampleDetails platform={selected} /></div>
      </div>
    </div>
  </section>;
}
