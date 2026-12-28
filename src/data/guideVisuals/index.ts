import type { PostGuideImageAsset } from '@/types/komanavi';

export interface UniversityVisualRecord {
  id: string;
  name: string;
  summary?: string;
  heroImage?: PostGuideImageAsset | null;
  secondaryImage?: PostGuideImageAsset | null;
  photos?: Array<PostGuideImageAsset & { useInGuide?: boolean }>;
}

const SHARD_LOADERS: Record<string, () => Promise<{ default: UniversityVisualRecord }>> = {
  aogaku: () => import('./aogaku.json') as Promise<{ default: UniversityVisualRecord }>,
  chiba: () => import('./chiba.json') as Promise<{ default: UniversityVisualRecord }>,
  chibatech: () => import('./chibatech.json') as Promise<{ default: UniversityVisualRecord }>,
  chukyo: () => import('./chukyo.json') as Promise<{ default: UniversityVisualRecord }>,
  chuo: () => import('./chuo.json') as Promise<{ default: UniversityVisualRecord }>,
  doshisha: () => import('./doshisha.json') as Promise<{ default: UniversityVisualRecord }>,
  fukuoka: () => import('./fukuoka.json') as Promise<{ default: UniversityVisualRecord }>,
  gakushuin: () => import('./gakushuin.json') as Promise<{ default: UniversityVisualRecord }>,
  hiroshima: () => import('./hiroshima.json') as Promise<{ default: UniversityVisualRecord }>,
  hitotsubashi: () => import('./hitotsubashi.json') as Promise<{ default: UniversityVisualRecord }>,
  hokudai: () => import('./hokudai.json') as Promise<{ default: UniversityVisualRecord }>,
  hosei: () => import('./hosei.json') as Promise<{ default: UniversityVisualRecord }>,
  icu: () => import('./icu.json') as Promise<{ default: UniversityVisualRecord }>,
  isct: () => import('./isct.json') as Promise<{ default: UniversityVisualRecord }>,
  kagoshima: () => import('./kagoshima.json') as Promise<{ default: UniversityVisualRecord }>,
  kanazawa: () => import('./kanazawa.json') as Promise<{ default: UniversityVisualRecord }>,
  kansai: () => import('./kansai.json') as Promise<{ default: UniversityVisualRecord }>,
  kindai: () => import('./kindai.json') as Promise<{ default: UniversityVisualRecord }>,
  kobe: () => import('./kobe.json') as Promise<{ default: UniversityVisualRecord }>,
  kokugakuin: () => import('./kokugakuin.json') as Promise<{ default: UniversityVisualRecord }>,
  komazawa: () => import('./komazawa.json') as Promise<{ default: UniversityVisualRecord }>,
  konan: () => import('./konan.json') as Promise<{ default: UniversityVisualRecord }>,
  kumamoto: () => import('./kumamoto.json') as Promise<{ default: UniversityVisualRecord }>,
  kwangaku: () => import('./kwangaku.json') as Promise<{ default: UniversityVisualRecord }>,
  kyoto: () => import('./kyoto.json') as Promise<{ default: UniversityVisualRecord }>,
  kyotosangyo: () => import('./kyotosangyo.json') as Promise<{ default: UniversityVisualRecord }>,
  kyushu: () => import('./kyushu.json') as Promise<{ default: UniversityVisualRecord }>,
  meiji: () => import('./meiji.json') as Promise<{ default: UniversityVisualRecord }>,
  meijigakuin: () => import('./meijigakuin.json') as Promise<{ default: UniversityVisualRecord }>,
  meijo: () => import('./meijo.json') as Promise<{ default: UniversityVisualRecord }>,
  nagoya: () => import('./nagoya.json') as Promise<{ default: UniversityVisualRecord }>,
  nihon: () => import('./nihon.json') as Promise<{ default: UniversityVisualRecord }>,
  niigata: () => import('./niigata.json') as Promise<{ default: UniversityVisualRecord }>,
  ocha: () => import('./ocha.json') as Promise<{ default: UniversityVisualRecord }>,
  okayama: () => import('./okayama.json') as Promise<{ default: UniversityVisualRecord }>,
  osaka: () => import('./osaka.json') as Promise<{ default: UniversityVisualRecord }>,
  rikkyo: () => import('./rikkyo.json') as Promise<{ default: UniversityVisualRecord }>,
  ritsumei: () => import('./ritsumei.json') as Promise<{ default: UniversityVisualRecord }>,
  ryukoku: () => import('./ryukoku.json') as Promise<{ default: UniversityVisualRecord }>,
  seikei: () => import('./seikei.json') as Promise<{ default: UniversityVisualRecord }>,
  senshu: () => import('./senshu.json') as Promise<{ default: UniversityVisualRecord }>,
  shibaura: () => import('./shibaura.json') as Promise<{ default: UniversityVisualRecord }>,
  shinshu: () => import('./shinshu.json') as Promise<{ default: UniversityVisualRecord }>,
  sophia: () => import('./sophia.json') as Promise<{ default: UniversityVisualRecord }>,
  teikyo: () => import('./teikyo.json') as Promise<{ default: UniversityVisualRecord }>,
  tmu: () => import('./tmu.json') as Promise<{ default: UniversityVisualRecord }>,
  tohoku: () => import('./tohoku.json') as Promise<{ default: UniversityVisualRecord }>,
  tohokugakuin: () => import('./tohokugakuin.json') as Promise<{ default: UniversityVisualRecord }>,
  toyo: () => import('./toyo.json') as Promise<{ default: UniversityVisualRecord }>,
  tsukuba: () => import('./tsukuba.json') as Promise<{ default: UniversityVisualRecord }>,
  tufs: () => import('./tufs.json') as Promise<{ default: UniversityVisualRecord }>,
  tus: () => import('./tus.json') as Promise<{ default: UniversityVisualRecord }>,
  utokyo: () => import('./utokyo.json') as Promise<{ default: UniversityVisualRecord }>,
  waseda: () => import('./waseda.json') as Promise<{ default: UniversityVisualRecord }>,
  ynu: () => import('./ynu.json') as Promise<{ default: UniversityVisualRecord }>,
};

const shardCache = new Map<string, UniversityVisualRecord>();

export const GUIDE_VISUAL_UNIVERSITY_IDS = Object.freeze(Object.keys(SHARD_LOADERS));

export function getCachedUniversityVisualShard(uniId: string): UniversityVisualRecord | undefined {
  return shardCache.get(uniId);
}

export async function loadUniversityVisualShard(uniId: string): Promise<UniversityVisualRecord | undefined> {
  const cached = shardCache.get(uniId);
  if (cached) return cached;
  const loader = SHARD_LOADERS[uniId];
  if (!loader) return undefined;
  const mod = await loader();
  const record = mod.default;
  shardCache.set(uniId, record);
  return record;
}
