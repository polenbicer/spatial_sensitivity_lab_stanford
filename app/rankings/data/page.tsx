import RankingExplorer from '../ranking-explorer';

export const metadata = {
  title: 'Detailed Rankings & Exports | Spatial Sensitivity Lab',
  description: 'Inspect and export the original within-city rankings for Amsterdam and Brussels.',
};

export default function RankingDataPage() {
  return <RankingExplorer />;
}
