'use client';

import { useState, type CSSProperties } from 'react';
import { useStory } from './useStory';
import './lesson-studio.css';

const capacities = [12, 24, 36, 48, 60];
const frames = ['Meet the fleet', 'Find the index', 'Read the value'];

export function LessonStudio() {
  const story = useStory(frames.length, 3400);
  const [student, setStudent] = useState(false);
  const [index, setIndex] = useState(2);
  const number = capacities[index];
  const line = String(index + 1).padStart(2, '0');
  const captions = [
    'Each shuttle has a seat count. Store the five counts together in an array.',
    `Counting starts at zero. Shuttle ${line} is at index ${index}.`,
    `Read seats[${index}] to get ${number}, the capacity of shuttle ${line}.`,
  ];

  function changeView() {
    setStudent(value => !value);
    story.select(0);
  }

  return <section className="ks-studio" id="learning" aria-labelledby="studio-title">
    <div className="k-container ks-studio-layout">
      <div className="ks-studio-copy">
        <span className="k-eyebrow">ANIMATION STUDIO</span>
        <h2 id="studio-title">Teach an idea<br />in <em>three scenes.</em></h2>
        <p>Turn a campus shuttle route into a lesson on arrays. Choose a shuttle in the storyboard, then publish the example to see how a student steps through it.</p>
        <a href="#learning-resources">Open the lesson materials <span aria-hidden="true">↘</span></a>
      </div>
      <div className="ks-film" ref={story.ref}>
        <div className="ks-film-toolbar">
          <span><i aria-hidden="true" />{student ? 'Student lesson' : 'Faculty storyboard'}</span>
          <button type="button" onClick={changeView}>{student ? 'Back to storyboard' : 'Publish sample lesson'} <span aria-hidden="true">↗</span></button>
        </div>
        <div className="ks-frame" data-shot={story.step} style={{ '--stop': index } as CSSProperties}>
          <div className="ks-skyprint" aria-hidden="true" />
          <div className="ks-frame-title">
            <span>COMPUTER SCIENCE / ARRAYS</span>
            <strong>Campus<br /><em>shuttle.</em></strong>
          </div>
          <div className="ks-city" aria-hidden="true"><i /><i /><i /><i /><i /><i /><i /></div>
          <div className="ks-road" aria-hidden="true" />
          <div className="ks-bus" aria-hidden="true">
            <div className="ks-bus-upper"><i /><i /><i /><i /></div>
            <span className="ks-bus-type">KALVI TRANSIT</span>
            <b>{line}</b><i className="ks-wheel ks-wheel-front" /><i className="ks-wheel ks-wheel-back" />
          </div>
          <div className="ks-destination"><span>{story.step === 0 ? 'FLEET' : story.step === 1 ? 'INDEX' : 'CAPACITY'}</span>
            <b key={`${story.step}-${index}`}>{story.step === 0 ? '05' : story.step === 1 ? `[${index}]` : number}</b>
          </div>
        </div>
        <div className="ks-values">
          <span>seats</span>
          {capacities.map((value, position) => student
            ? <span className="ks-array-item" data-active={position === index} key={value}>{value}</span>
            : <button type="button" className="ks-array-item" key={value} aria-pressed={position === index}
                aria-label={`Choose shuttle ${position + 1} with ${value} seats`}
                onClick={() => { setIndex(position); story.select(1); }}>{value}</button>)}
        </div>
        <div className="ks-script">
          <div><small>{student ? 'LESSON' : 'SCENE'} {story.step + 1} / {frames.length}</small><h3>{frames[story.step]}</h3></div>
          <p>{captions[story.step]}</p>
        </div>
        <div className="ks-film-controls">
          <div className="ks-timeline" aria-label="Lesson scenes">
            {frames.map((frame, i) => <button key={frame} type="button" aria-label={`Scene ${i + 1}: ${frame}`} aria-pressed={story.step === i} onClick={() => story.select(i)}><i /></button>)}
          </div>
          {student && <button type="button" disabled={story.step === 0} onClick={() => story.select(story.step - 1)}>Back</button>}
          <button type="button" onClick={story.playing ? story.pause : story.finished ? story.replay : story.resume}>{story.playing ? 'Pause' : story.finished ? 'Replay' : 'Play scenes'}</button>
          {student && <button type="button" disabled={story.finished} onClick={() => story.select(story.step + 1)}>Next</button>}
        </div>
      </div>
    </div>
  </section>;
}
