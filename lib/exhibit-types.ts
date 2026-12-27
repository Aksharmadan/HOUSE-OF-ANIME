export type AssetKind = 'photo' | 'glb' | 'usdz' | 'video'
export const studios = ['exhibition', 'neutral', 'light'] as const
export const rooms = ['dark', 'white', 'japanese', 'modern'] as const
export type Studio = (typeof studios)[number]
export type Room = (typeof rooms)[number]
export type Exhibit = {
  enabled: boolean
  accent: string
  lettering: string
  hero?: string
  poster?: string
  photos: string[]
  frames: string[]
  model?: string
  usdz?: string
  video?: string
  featureFilm?: boolean
  chapters: { image: string; title: string; detail: string }[]
  hotspots: { title: string; detail: string; position: [number, number, number] }[]
  measurements: { height?: number; width?: number; depth?: number; material: string }
  orbit: [number, number]
  orientation: [number, number, number]
  scale: number
  studio: Studio
  ar: boolean
  placement: 'floor' | 'wall'
  nativeScaleVerified: boolean
  variants?: string[]
  tags?: string[]
}
export type ExhibitDraft = { draft: Exhibit; revision: number; published: boolean }
export type CollectorSettings = {
  title: string
  series: string
  characters: string
  interests: string
  room: Room
  layout: string[]
  avatar?: string
}
export type Collectible = {
  id: string
  name: string
  series: string
  image: string
  qty: number
  date: string
  note: string
  favorite: boolean
  archived: boolean
  model?: Exhibit
}
export type Collection = {
  settings: CollectorSettings
  figures: Collectible[]
  joined: string
  shareKey?: string
  growth: { month: string; qty: number }[]
}
export type DropProduct = {
  id: string
  name: string
  series: string
  image: string
  edition: number
  cap: number
  available: number
}
export type Drop = {
  id: string
  title: string
  story: string
  starts: string
  ends?: string
  early?: string
  dispatch?: string
  terms?: string
  state: 'draft' | 'published' | 'postponed' | 'cancelled'
  access: 'invite' | 'collector'
  campaign?: string
  campaignImage?: string
  products: DropProduct[]
  waiting?: { reminders: boolean; restock: boolean }
  metrics?: {
    waitlist: number
    invited: number
    eligible: number
    reserved: number
    purchased: number
    failures: number
    revenue: string
    converted: number
  }
}
export type ProductRelease = {
  id: string
  starts: string
  dispatch?: string
  terms?: string
  available: number
  state: string
  upcoming: boolean
  member: boolean
  authorized: boolean
}
export const assetUrl = (id: string) => '/exhibit-media/' + id
