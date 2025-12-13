import {
  TbChartColumn,
  TbChartBar,
  TbChartLine,
  TbChartAreaLine,
  TbChartHistogram,
  TbChartScatter,
  TbChartPieFilled,
  TbChartDonut3,
  TbChartFunnel,
  TbChartTreemap,
  TbChartArcs3,
  TbChartRadar,
  TbChartSankey,
  TbGauge,
  TbNetwork,
  TbTable,
} from 'react-icons/tb'
import { BsBarChartLine } from 'react-icons/bs'
import { PiTreeStructure } from 'react-icons/pi'

export const POWERBI_VISUALS = [
  { id: 'bar', name: 'Clustered Column Chart', Icon: TbChartColumn },
  { id: 'horizontal_bar', name: 'Clustered Bar Chart', Icon: TbChartBar },
  { id: 'line', name: 'Line Chart', Icon: TbChartLine },
  { id: 'area', name: 'Area Chart', Icon: TbChartAreaLine },
  { id: 'combo', name: 'Line & Clustered Column', Icon: BsBarChartLine },
  { id: 'waterfall', name: 'Waterfall Chart', Icon: TbChartHistogram },
  { id: 'scatter', name: 'Scatter Chart', Icon: TbChartScatter },
  { id: 'pie', name: 'Pie Chart', Icon: TbChartPieFilled },
  { id: 'donut', name: 'Donut Chart', Icon: TbChartDonut3 },
  { id: 'funnel', name: 'Funnel Chart', Icon: TbChartFunnel },
  { id: 'treemap', name: 'Treemap', Icon: TbChartTreemap },
  { id: 'sunburst', name: 'Sunburst', Icon: TbChartArcs3 },
  { id: 'radar', name: 'Radar Chart', Icon: TbChartRadar },
  { id: 'gauge', name: 'Gauge', Icon: TbGauge },
  { id: 'decomposition_tree', name: 'Decomposition Tree', Icon: PiTreeStructure },
  { id: 'sankey', name: 'Sankey Diagram', Icon: TbChartSankey },
  { id: 'network', name: 'Network Graph', Icon: TbNetwork },
  { id: 'table', name: 'Table', Icon: TbTable },
]

export const VISUAL_BY_ID = Object.fromEntries(POWERBI_VISUALS.map(v => [v.id, v]))
