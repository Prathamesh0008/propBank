'use client';

import { useState } from 'react';
import type { ProjectDraft } from '@/lib/new-project-domain';
import {
  createEmptyTowerProgress,
  todayIsoDate,
  type ConstructionUpdate,
  type TowerConstructionProgress,
} from '@/lib/construction-progress';
import SessionMediaImage from '@/components/SessionMediaImage';
import styles from './AdminProjects.module.css';

interface AdminConstructionProgressEditorProps {
  form: ProjectDraft;
  editing: boolean;
  busy: boolean;
  uploadingKey: string;
  onChange: (next: TowerConstructionProgress[]) => void;
  onUploadPhoto: (file: File, towerId: string, updateId?: string) => Promise<void>;
  onRemovePhoto: (url: string, towerId: string, updateId?: string) => void;
  issue: (path: string) => string | undefined;
}

export function AdminConstructionProgressEditor({
  form,
  editing,
  busy,
  uploadingKey,
  onChange,
  onUploadPhoto,
  onRemovePhoto,
  issue,
}: AdminConstructionProgressEditorProps) {
  const towers = form.constructionProgress || [];
  const [expandedHistory, setExpandedHistory] = useState<Record<string, boolean>>({});

  const showSection =
    form.constructionStatus === 'under_construction' ||
    form.phases.some((p) => p.constructionStatus === 'under_construction') ||
    towers.length > 0;

  if (!showSection) return null;

  const updateTower = (id: string, patch: Partial<TowerConstructionProgress>) => {
    onChange(towers.map((t) => (t.id === id ? { ...t, ...patch } : t)));
  };

  const addTower = () => {
    const defaultPhaseId = form.phases[0]?.id || '';
    const nextLabel = `Tower ${String.fromCharCode(65 + towers.length)}`;
    onChange([...towers, createEmptyTowerProgress(defaultPhaseId, nextLabel)]);
  };

  const removeTower = (tower: TowerConstructionProgress) => {
    if (!window.confirm(`Remove construction progress for ${tower.towerName || 'this tower'}?`)) return;
    onChange(towers.filter((t) => t.id !== tower.id));
  };

  const addHistoryEntry = (tower: TowerConstructionProgress) => {
    const entry: ConstructionUpdate = {
      id: crypto.randomUUID(),
      updateDate: todayIsoDate(),
      completedSlabs: tower.completedSlabs || 0,
      overallProgress: tower.overallProgress,
      currentStage: tower.currentStage || '',
      description: '',
      photoUrls: [],
      status: 'draft',
    };
    updateTower(tower.id, { updates: [entry, ...(tower.updates || [])] });
    setExpandedHistory((prev) => ({ ...prev, [tower.id]: true }));
  };

  const updateHistoryEntry = (
    tower: TowerConstructionProgress,
    updateId: string,
    patch: Partial<ConstructionUpdate>
  ) => {
    updateTower(tower.id, {
      updates: (tower.updates || []).map((u) => (u.id === updateId ? { ...u, ...patch } : u)),
    });
  };

  const removeHistoryEntry = (tower: TowerConstructionProgress, updateId: string) => {
    if (!window.confirm('Remove this construction update from history?')) return;
    updateTower(tower.id, {
      updates: (tower.updates || []).filter((u) => u.id !== updateId),
    });
  };

  return (
    <section className={styles.progressSection} aria-labelledby="admin-construction-progress">
      <div className={styles.progressHeader}>
        <div>
          <h3 id="admin-construction-progress">Construction Progress (Tower-wise)</h3>
          <p className={styles.mutedNote}>
            Track slabs, overall progress, site photos, and dated update history. Draft updates remain private until published.
          </p>
        </div>
        <button type="button" onClick={addTower} disabled={busy}>
          + Add Tower Progress
        </button>
      </div>

      {!towers.length && (
        <p className={styles.mutedNote}>
          No tower progress records added yet. Add a tower to record slabs, milestones, and site updates.
        </p>
      )}

      {towers.map((tower, towerIndex) => {
        const historyOpen = Boolean(expandedHistory[tower.id]);
        const basePath = `constructionProgress.${towerIndex}`;

        return (
          <fieldset key={tower.id} className={styles.progressTower}>
            <legend>
              {tower.towerName || `Tower ${towerIndex + 1}`}{' '}
              <span className={tower.status === 'published' ? styles.badgePublic : styles.badgePrivate}>
                {tower.status === 'published' ? 'Published' : 'Draft'}
              </span>
            </legend>

            <div className={styles.grid}>
              <label>
                Building / Tower name *
                <input
                  data-project-field={`${basePath}.towerName`}
                  aria-invalid={!!issue(`${basePath}.towerName`) || undefined}
                  value={tower.towerName}
                  maxLength={160}
                  onChange={(e) => updateTower(tower.id, { towerName: e.target.value })}
                  placeholder="e.g., Tower A"
                />
                {issue(`${basePath}.towerName`) && (
                  <span className={styles.fieldError}>{issue(`${basePath}.towerName`)}</span>
                )}
              </label>

              {form.phases.length > 0 && (
                <label>
                  Associated phase
                  <select
                    data-project-field={`${basePath}.phaseId`}
                    value={tower.phaseId}
                    onChange={(e) => updateTower(tower.id, { phaseId: e.target.value })}
                  >
                    <option value="">Select phase</option>
                    {form.phases.map((p, idx) => (
                      <option key={p.id} value={p.id}>
                        {p.name || `Phase ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </label>
              )}

              <label>
                Total planned floor slabs
                <input
                  type="number"
                  min="1"
                  step="1"
                  data-project-field={`${basePath}.plannedSlabs`}
                  aria-invalid={!!issue(`${basePath}.plannedSlabs`) || undefined}
                  value={tower.plannedSlabs ?? ''}
                  onChange={(e) =>
                    updateTower(tower.id, {
                      plannedSlabs: e.target.value === '' ? undefined : Math.trunc(e.target.valueAsNumber),
                    })
                  }
                />
                {issue(`${basePath}.plannedSlabs`) && (
                  <span className={styles.fieldError}>{issue(`${basePath}.plannedSlabs`)}</span>
                )}
              </label>

              <label>
                Completed floor slabs *
                <input
                  type="number"
                  min="0"
                  step="1"
                  data-project-field={`${basePath}.completedSlabs`}
                  aria-invalid={!!issue(`${basePath}.completedSlabs`) || undefined}
                  value={tower.completedSlabs}
                  onChange={(e) =>
                    updateTower(tower.id, {
                      completedSlabs: e.target.value === '' ? 0 : Math.trunc(e.target.valueAsNumber),
                    })
                  }
                />
                {issue(`${basePath}.completedSlabs`) && (
                  <span className={styles.fieldError}>{issue(`${basePath}.completedSlabs`)}</span>
                )}
              </label>

              <label>
                Current construction stage
                <input
                  value={tower.currentStage}
                  maxLength={160}
                  placeholder="e.g., RCC structure in progress"
                  onChange={(e) => updateTower(tower.id, { currentStage: e.target.value })}
                />
              </label>

              <label>
                Overall progress % (optional)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  data-project-field={`${basePath}.overallProgress`}
                  aria-invalid={!!issue(`${basePath}.overallProgress`) || undefined}
                  value={tower.overallProgress ?? ''}
                  placeholder="Not auto-calculated from slabs"
                  onChange={(e) =>
                    updateTower(tower.id, {
                      overallProgress: e.target.value === '' ? undefined : e.target.valueAsNumber,
                    })
                  }
                />
                {issue(`${basePath}.overallProgress`) && (
                  <span className={styles.fieldError}>{issue(`${basePath}.overallProgress`)}</span>
                )}
              </label>

              <label>
                Progress update date
                <input
                  type="date"
                  max={todayIsoDate()}
                  data-project-field={`${basePath}.updateDate`}
                  aria-invalid={!!issue(`${basePath}.updateDate`) || undefined}
                  value={tower.updateDate}
                  onChange={(e) => updateTower(tower.id, { updateDate: e.target.value })}
                />
                {issue(`${basePath}.updateDate`) && (
                  <span className={styles.fieldError}>{issue(`${basePath}.updateDate`)}</span>
                )}
              </label>

              <label>
                Visibility status
                <select
                  value={tower.status}
                  onChange={(e) =>
                    updateTower(tower.id, { status: e.target.value as 'draft' | 'published' })
                  }
                >
                  <option value="draft">Draft (private)</option>
                  <option value="published">Published (visible on live page)</option>
                </select>
              </label>

              <label>
                Expected next milestone (optional)
                <input
                  value={tower.nextMilestone || ''}
                  maxLength={160}
                  placeholder="e.g., 17th floor slab"
                  onChange={(e) =>
                    updateTower(tower.id, { nextMilestone: e.target.value || undefined })
                  }
                />
              </label>

              <label>
                Expected next milestone date (optional)
                <input
                  type="date"
                  value={tower.nextMilestoneDate || ''}
                  onChange={(e) =>
                    updateTower(tower.id, { nextMilestoneDate: e.target.value || undefined })
                  }
                />
              </label>

              <label className={styles.fullSpan}>
                Update description (optional)
                <textarea
                  maxLength={2000}
                  value={tower.description || ''}
                  placeholder="Summary of current site activity"
                  onChange={(e) =>
                    updateTower(tower.id, { description: e.target.value || undefined })
                  }
                />
              </label>
            </div>

            <div className={styles.progressSubBlock}>
              <div className={styles.unitPlansHeader}>
                <h4>Site Photographs</h4>
                <small>JPG, PNG, WebP up to 10 MB</small>
              </div>
              {!editing && (
                <p className={styles.mutedNote}>Save the project draft to upload construction photographs.</p>
              )}
              <label className={styles.inlineUpload}>
                <span>
                  {uploadingKey === `construction:${tower.id}` ? 'Uploading…' : '+ Upload site photo'}
                </span>
                <input
                  type="file"
                  disabled={!editing || busy}
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void onUploadPhoto(file, tower.id);
                    e.target.value = '';
                  }}
                />
              </label>
              {(tower.photoUrls || []).length > 0 && (
                <div className={styles.progressPhotoRow}>
                  {(tower.photoUrls || []).map((url) => (
                    <div key={url} className={styles.progressPhotoItem}>
                      <SessionMediaImage src={url} alt={`${tower.towerName} site photo`} width={120} height={80} />
                      <button type="button" onClick={() => onRemovePhoto(url, tower.id)}>
                        Remove
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.progressSubBlock}>
              <div className={styles.progressToolbar}>
                <button
                  type="button"
                  onClick={() =>
                    setExpandedHistory((prev) => ({ ...prev, [tower.id]: !prev[tower.id] }))
                  }
                >
                  {historyOpen
                    ? 'Hide update history'
                    : `Update history (${(tower.updates || []).length})`}
                </button>
                <button type="button" onClick={() => addHistoryEntry(tower)}>
                  + Add Dated Update
                </button>
                <button type="button" onClick={() => removeTower(tower)}>
                  Remove Tower
                </button>
              </div>

              {historyOpen && (
                <div className={styles.historyList}>
                  {!(tower.updates || []).length && (
                    <p className={styles.mutedNote}>No historical updates recorded for this tower yet.</p>
                  )}
                  {(tower.updates || []).map((entry) => (
                    <div key={entry.id} className={styles.historyEntry}>
                      <div className={styles.grid}>
                        <label>
                          Update date *
                          <input
                            type="date"
                            max={todayIsoDate()}
                            value={entry.updateDate}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, { updateDate: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Completed slabs
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={entry.completedSlabs}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, {
                                completedSlabs: e.target.value === '' ? 0 : Math.trunc(e.target.valueAsNumber),
                              })
                            }
                          />
                        </label>
                        <label>
                          Overall progress % (optional)
                          <input
                            type="number"
                            min="0"
                            max="100"
                            step="1"
                            value={entry.overallProgress ?? ''}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, {
                                overallProgress: e.target.value === '' ? undefined : e.target.valueAsNumber,
                              })
                            }
                          />
                        </label>
                        <label>
                          Visibility
                          <select
                            value={entry.status}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, {
                                status: e.target.value as 'draft' | 'published',
                              })
                            }
                          >
                            <option value="draft">Draft</option>
                            <option value="published">Published</option>
                          </select>
                        </label>
                        <label>
                          Construction stage
                          <input
                            maxLength={160}
                            value={entry.currentStage}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, { currentStage: e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Milestone changes (optional)
                          <input
                            maxLength={500}
                            value={entry.milestoneChanges || ''}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, {
                                milestoneChanges: e.target.value || undefined,
                              })
                            }
                          />
                        </label>
                        <label className={styles.fullSpan}>
                          Update description
                          <textarea
                            maxLength={2000}
                            value={entry.description || ''}
                            onChange={(e) =>
                              updateHistoryEntry(tower, entry.id, {
                                description: e.target.value || undefined,
                              })
                            }
                          />
                        </label>
                      </div>
                      <div className={styles.planActions}>
                        <label className={styles.inlineUpload}>
                          <span>
                            {uploadingKey === `construction:${tower.id}:${entry.id}`
                              ? 'Uploading…'
                              : '+ Add update photo'}
                          </span>
                          <input
                            type="file"
                            disabled={!editing || busy}
                            accept="image/jpeg,image/png,image/webp"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) void onUploadPhoto(file, tower.id, entry.id);
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button type="button" onClick={() => removeHistoryEntry(tower, entry.id)}>
                          Remove update
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </fieldset>
        );
      })}
    </section>
  );
}
