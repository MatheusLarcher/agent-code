import type { AgentTrack, TrackMap } from './agentTracks'
import { roleFromSubagentType, roleName } from './crew'

/** Quem lançou um neto/bisneto: o nome do papel do pai; '' = a própria conversa (ou pai já fora do mapa). */
export function calledBy(tracks: TrackMap, track: AgentTrack): string {
  const parent = track.parentId ? tracks[track.parentId] : undefined
  if (!parent) return ''
  const role = roleFromSubagentType(parent.subagentType)
  return role === 'subagente' ? parent.subagentType || 'subagente' : roleName(role)
}
