'use client'

import { Led, Section, Table } from '@liberation-data/desk/react'
import type { Column } from '@liberation-data/desk/react'
import { useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { filesTable } from './FilesOnDisk'
import type { ModelFiles } from './FilesOnDisk'
import type { ModelActions } from './modelActions'
import { ModelDetail, PinMark } from './ModelDetail'
import type { DetailActions } from './ModelDetail'
import { filesOf, unusable } from './modelFiles'
import { chosenGroup, groupKinds, groupName, groupPinned, groupSize, groupState } from './modelGroups'
import type { ModelGroup } from './modelGroups'
import { sizeWords } from './modelList'
import { useStudio } from './state'

/**
 * The Models window's Installed tab (#213; "On server" with a server): the models in this computer's cache or on the
 * server, one row a model, the chosen one's detail beside them, and with it, here, the model's files on disk, each with
 * its size and Delete. At the foot, the files no model can use: unreadable files, and partial downloads no catalogue set
 * resumes. `files` is null with a server or hosted, where the files aren't this computer's; `setIds` the ids of the
 * sets Get models offers, null until the catalogue is read (offeredIds). `lead` is what is said above the list (why it
 * takes no loads, or that getting models is off).
 */
export function Installed({ groups, server, actions, idle, act, files, setIds, empty, lead }: {
  groups: readonly ModelGroup[]
  server: string | null
  actions: ModelActions
  idle: string | null
  act: DetailActions
  files: ModelFiles | null
  setIds: ReadonlySet<string> | null
  /** What the list says when it lists none. */
  empty: string
  lead?: ReactNode
}) {
  const { pending, failures, underway } = useStudio()
  const [picked, pick] = useState<string | null>(null)
  // the first is shown until one is chosen, so the detail is never empty beside a list that isn't
  const group = chosenGroup(groups, picked) ?? groups[0] ?? null
  const columns = useMemo(() => installedColumns(id => pending.has(id), id => failures.has(id), server, actions.held), [pending, failures, server, actions.held])
  const unused = files ? unusable(files.rows, setIds) : []
  const list = (
    <Table
      label={server ? `Models on ${server}` : 'Models in the cache'}
      rows={[...groups]}
      columns={columns}
      rowId={g => g.key}
      selection="single"
      selected={group?.key ?? null}
      onSelect={id => pick(id)}
      empty={empty}
    />
  )
  return (
    <div className={group ? 'studio-models-body' : 'studio-models-body studio-models-body-alone'}>
      <div className="studio-models-scroll" role="region" aria-label="Installed models" tabIndex={0}>
        {lead}
        {/* With a server, the title bar says where the list is (#236), so it starts with the list rather than a heading */}
        {server ? list : <Section title="In the cache">{list}</Section>}
        {files && unused.length > 0 && (
          <Section title="Can't be used">
            {filesTable(files, unused, { label: 'Files no model can use', empty: '', why: true, repo: true })}
          </Section>
        )}
      </div>
      {group && (
        <div className="studio-models-aside">
          <ModelDetail group={group} server={server} can={actions} pending={pending} failures={failures} underway={underway} idle={idle} act={act}>
            {files?.read && (
              <section className="studio-model-kind" aria-label="Files">
                <h4 className="studio-model-kind-title">Files</h4>
                {filesTable(files, filesOf(group.models.flatMap(m => m.parts), files.rows), { label: `Files of ${groupName(group)}`, empty: 'None listed in the cache.' })}
              </section>
            )}
          </ModelDetail>
        </div>
      )}
    </div>
  )
}

/** The installed list's columns: the state's light, the model (pinned, a stub, a failed load), its kinds and its size. */
function installedColumns(busy: (id: string) => boolean, failed: (id: string) => boolean, server: string | null,
  held: ModelActions['held']): Column<ModelGroup>[] {
  return [
    {
      key: 'state', header: <span className="studio-sr">State</span>, width: '2rem',
      render: g => {
        const s = groupState(g, busy, server, failed, held)
        return <span className="studio-state" title={s.words}><Led color={s.color} label={s.words} /></span>
      },
    },
    {
      key: 'name', header: 'Model',
      render: g => (
        <span className={g.models.some(m => failed(m.id)) ? 'studio-failure' : undefined}>
          {groupName(g)}{groupPinned(g) && <PinMark />}{g.models.some(m => m.stub) && <span className="studio-badge">stub</span>}
        </span>
      ),
    },
    { key: 'kind', header: 'Kind', width: '9rem', render: g => <span className="desk-text-muted">{groupKinds(g)}</span> },
    { key: 'size', header: 'Size', numeric: true, width: '5.5rem', render: g => sizeWords(groupSize(g)) },
  ]
}
