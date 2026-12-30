"use client";

import { useState } from 'react';
import { type TowerConstructionProgress } from '@/lib/construction-progress';
import { projectDate } from './ProjectPresentation';
import SessionMediaImage from '@/components/SessionMediaImage';
import styles from './ProjectConstructionProgress.module.css';

interface ProjectConstructionProgressProps {
  towers: TowerConstructionProgress[];
  preview?: boolean;
  onOpenImage?: (url: string, title: string) => void;
}

/** Lightweight schematic SVG/CSS building elevation derived strictly from saved slab data. */
function TowerSchematic({
  towerName,
  plannedSlabs,
  completedSlabs,
}: {
  towerName: string;
  plannedSlabs?: number;
  completedSlabs: number;
}) {
  const total = plannedSlabs && plannedSlabs > 0 ? plannedSlabs : Math.max(completedSlabs, 1);
  const clampedCompleted = Math.min(Math.max(completedSlabs, 0), total);
  const visibleFloors = Math.min(total, 40);
  const completedFloors = Math.round((clampedCompleted / total) * visibleFloors);
  const slabHeight = visibleFloors > 24 ? 7 : visibleFloors > 14 ? 9 : 12;
  const gap = 3;
  const width = 128;
  const padTop = 18;
  const padBottom = 18;
  const height = padTop + visibleFloors * (slabHeight + gap) + padBottom;
  const summary = plannedSlabs
    ? `${towerName}: ${clampedCompleted} of ${plannedSlabs} planned floor slabs completed`
    : `${towerName}: ${clampedCompleted} floor slabs completed`;

  return (
    <div className={styles.schematicWrap}>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className={styles.schematicSvg}
        role="img"
        aria-label={summary}
      >
        {/* Ground line */}
        <line
          x1="8"
          y1={height - padBottom + 2}
          x2={width - 8}
          y2={height - padBottom + 2}
          stroke="#0b1d39"
          strokeWidth="2"
        />
        {/* Outer building frame */}
        <rect
          x="24"
          y={padTop - 4}
          width="80"
          height={visibleFloors * (slabHeight + gap) + 5}
          rx="3"
          fill="#f8f9fb"
          stroke="#cbd5e1"
          strokeWidth="1.2"
        />
        {/* Slabs rendered bottom-up */}
        {Array.from({ length: visibleFloors }, (_, index) => {
          const isCompleted = index < completedFloors;
          const isActive = index === completedFloors && clampedCompleted < total;
          const y = height - padBottom - (index + 1) * (slabHeight + gap);
          const fill = isCompleted ? '#0f5c43' : isActive ? '#d4a96a' : '#e5e9f0';
          return (
            <rect
              key={index}
              x="30"
              y={y}
              width="68"
              height={slabHeight}
              rx="1.5"
              fill={fill}
            />
          );
        })}
      </svg>
      <div className={styles.schematicLegend}>
        <strong>
          {clampedCompleted}
          {plannedSlabs ? ` / ${plannedSlabs}` : ''} slabs
        </strong>
        <span>
          <i className={styles.dotDone} /> Completed
          <i className={styles.dotRemaining} /> Remaining
        </span>
        <small>Schematic illustration, not an architectural drawing.</small>
      </div>
    </div>
  );
}

export default function ProjectConstructionProgress({
  towers,
  preview = false,
  onOpenImage,
}: ProjectConstructionProgressProps) {
  const visibleTowers = preview ? towers : towers.filter((t) => t.status === 'published');
  const [selectedId, setSelectedId] = useState(visibleTowers[0]?.id || '');

  if (!visibleTowers.length) return null;

  const active = visibleTowers.find((t) => t.id === selectedId) || visibleTowers[0];
  const updates = [...(active.updates || [])]
    .filter((u) => preview || u.status === 'published')
    .sort((a, b) => (a.updateDate < b.updateDate ? 1 : -1));
  const latestPhotos = active.photoUrls || [];

  return (
    <section className={styles.section} aria-labelledby="project-construction-progress">
      <div className={styles.header}>
        <div>
          <p className={styles.eyebrow}>Construction status</p>
          <h2 id="project-construction-progress">Construction Progress</h2>
        </div>
        {active.updateDate && (
          <span className={styles.updatedAt}>Last updated {projectDate(active.updateDate)}</span>
        )}
      </div>

      {visibleTowers.length > 1 && (
        <div className={styles.towerTabs} role="tablist" aria-label="Select tower">
          {visibleTowers.map((tower) => (
            <button
              key={tower.id}
              type="button"
              role="tab"
              aria-selected={tower.id === active.id}
              className={tower.id === active.id ? styles.towerTabActive : styles.towerTab}
              onClick={() => setSelectedId(tower.id)}
            >
              {tower.towerName}
              {preview && tower.status !== 'published' && (
                <span className={styles.draftTag}>Draft</span>
              )}
            </button>
          ))}
        </div>
      )}

      <div className={styles.overviewGrid}>
        <TowerSchematic
          towerName={active.towerName}
          plannedSlabs={active.plannedSlabs}
          completedSlabs={active.completedSlabs}
        />

        <div className={styles.metricsCol}>
          <div className={styles.stageRow}>
            <h3>{active.towerName}</h3>
            {active.currentStage && (
              <span className={styles.stageBadge}>{active.currentStage}</span>
            )}
          </div>

          <dl className={styles.kpiRow}>
            <div>
              <dt>Completed slabs</dt>
              <dd>
                {active.completedSlabs}
                {active.plannedSlabs ? ` / ${active.plannedSlabs}` : ''}
              </dd>
            </div>
            {active.overallProgress !== undefined && (
              <div>
                <dt>Overall progress</dt>
                <dd>{active.overallProgress}%</dd>
              </div>
            )}
            {active.nextMilestone && (
              <div>
                <dt>Next milestone</dt>
                <dd>
                  {active.nextMilestone}
                  {active.nextMilestoneDate ? ` (${projectDate(active.nextMilestoneDate)})` : ''}
                </dd>
              </div>
            )}
          </dl>

          {active.overallProgress !== undefined && (
            <div
              className={styles.progressTrack}
              role="progressbar"
              aria-valuenow={active.overallProgress}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`${active.towerName} overall construction progress`}
            >
              <div
                className={styles.progressFill}
                style={{ width: `${Math.min(Math.max(active.overallProgress, 0), 100)}%` }}
              />
            </div>
          )}

          {active.description && <p className={styles.description}>{active.description}</p>}
        </div>
      </div>

      {latestPhotos.length > 0 && (
        <div className={styles.subSection}>
          <h3>Latest Site Photographs</h3>
          <div className={styles.photoGrid}>
            {latestPhotos.map((url, idx) => (
              <button
                key={url}
                type="button"
                className={styles.photoBtn}
                onClick={() => onOpenImage?.(url, `${active.towerName} construction photo ${idx + 1}`)}
              >
                {preview ? (
                  <SessionMediaImage
                    src={url}
                    alt={`${active.towerName} site photo ${idx + 1}`}
                    width={320}
                    height={200}
                  />
                ) : (
                  <img
                    src={url}
                    alt={`${active.towerName} site photo ${idx + 1}`}
                    loading="lazy"
                  />
                )}
              </button>
            ))}
          </div>
        </div>
      )}

      {updates.length > 0 && (
        <div className={styles.subSection}>
          <h3>Construction Update Timeline</h3>
          <ol className={styles.timeline}>
            {updates.map((u) => (
              <li key={u.id}>
                <div className={styles.timelineMeta}>
                  <time>{projectDate(u.updateDate)}</time>
                  <span>
                    {u.completedSlabs}
                    {active.plannedSlabs ? `/${active.plannedSlabs}` : ''} slabs
                    {u.overallProgress !== undefined ? ` · ${u.overallProgress}%` : ''}
                  </span>
                </div>
                <strong>{u.currentStage || 'Construction update'}</strong>
                {u.milestoneChanges && <p className={styles.milestoneNote}>{u.milestoneChanges}</p>}
                {u.description && <p>{u.description}</p>}
              </li>
            ))}
          </ol>
        </div>
      )}

      <p className={styles.disclaimer}>
        Construction progress information is supplied by project administration and may change.
        Physical construction completion does not imply legal occupancy approval or issuance of an Occupancy Certificate.
      </p>
    </section>
  );
}
