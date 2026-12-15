// Document model: same JSON format as the legacy single-file app
// (see ../src/index.html format comment). Extra fields per block/page type stay loose.
export interface Block {
  id: string
  type: string
  html?: string
  text?: string
  lang?: string
  tex?: string
  checked?: boolean
  open?: boolean
  toggle?: boolean
  indent?: number
  color?: string
  icon?: string
  page?: string
  db?: string
  views?: any[]
  rows?: string[][]
  hrow?: boolean
  hcol?: boolean
  bg?: string[][]
  url?: string
  title?: string
  desc?: string
  thumb?: string
  src?: string
  name?: string
  size?: number
  caption?: string
  width?: number
  align?: string
  height?: number
  label?: string
  actions?: any[]
  sync?: string
  orig?: boolean
  w?: number
  [key: string]: any
}

export interface DbProp {
  id: string
  name: string
  type: string
  options?: { id: string; name: string; color?: string; group?: string }[]
  expr?: string
  db?: string
  rel?: string
  target?: string
  calc?: string
  format?: string
  prefix?: string
  label?: string
  action?: any
  [key: string]: any
}

export interface Page {
  id: string
  title?: string
  icon?: string
  parent?: string | null
  cover?: string
  coverPos?: number
  font?: string
  smallText?: boolean
  fullWidth?: boolean
  locked?: boolean
  fav?: number
  created?: string
  updated?: string
  blocks: Block[]
  db?: { props: DbProp[]; views: any[]; [key: string]: any }
  props?: Record<string, any>
  comments?: any[]
  remind?: { date: string; rm?: string }
  [key: string]: any
}

export interface Doc {
  format: string
  version: number
  docId: string
  title: string
  icon?: string
  home: string
  modified?: string
  pages: Page[]
  assets?: Record<string, string>
  emojis?: { name: string; src: string }[]
  trash?: any[]
  templates?: any[]
  history?: any[]
  [key: string]: any
}
