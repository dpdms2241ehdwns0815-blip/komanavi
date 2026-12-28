import type { UniversityVisualRecord } from '@/data/guideVisuals';
import type { PostGuideImageAsset } from '@/types/komanavi';

function stockPhoto(id: number, slug: string, credit: string, alt: string, height = 533): PostGuideImageAsset {
  return {
    url: `https://images.pexels.com/photos/${id}/pexels-photo-${id}.jpeg?auto=compress&cs=tinysrgb&w=800`,
    width: 800,
    height,
    alt,
    author: credit,
    license: 'Pexels License',
    credit: `${credit} / Pexels`,
    sourceUrl: `https://www.pexels.com/photo/${slug}-${id}/`,
  };
}

export const CAMPUS_LIFE_IMAGES = {
  courses: {
    url: '/assets/guides/course-planning-students.webp',
    width: 960,
    height: 640,
    alt: '窓際の机で時間割を見ながら履修について話し合う二人の学生',
    author: 'コマナビ',
    license: 'コマナビ',
    credit: 'コマナビ',
  },
  lunch: {
    url: '/assets/guides/cafeteria-lunch-students.webp',
    width: 960,
    height: 640,
    alt: '学生食堂で定食を前に、笑顔で話しながら昼食をとる二人の学生',
    author: 'コマナビ',
    license: 'コマナビ',
    credit: 'コマナビ',
  },
  community: {
    url: '/assets/guides/student-library-portrait.webp',
    thumbUrl: '/assets/guides/student-library-portrait-thumb.webp',
    width: 960,
    height: 640,
    alt: '図書館の窓際で、スマートフォンを手に微笑む学生',
    author: 'コマナビ',
    license: 'コマナビ',
    credit: 'コマナビ',
  },
} satisfies Record<string, PostGuideImageAsset>;

export const GUIDE_PHOTOS = {
  courses: stockPhoto(5537531, 'crop-black-woman-writing-on-paper-near-unrecognizable-ethnic-girlfriend', 'Zen Chung', '資料を広げてノートを取る二人の学生の手元'),
  cafeteria: stockPhoto(6880541, 'close-up-of-a-meal', 'minchephoto photography', 'お盆に並ぶご飯、みそ汁、おかず'),
  community: stockPhoto(9430888, 'crop-unrecognizable-black-woman-writing-in-notebook-and-using-smartphone', 'Monstera Production', 'スマートフォンを手に、ノートに書き込む人の手元'),
  housing: stockPhoto(6348095, 'crop-unrecognizable-woman-sealing-carton-parcel-with-tape', 'Liza Summer', '引っ越し用の段ボール箱をテープで閉じる手元'),
  housingDorm: {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e0/TUAT_Hinoki-ryo_Dormitory.jpg/960px-TUAT_Hinoki-ryo_Dormitory.jpg',
    thumbUrl: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e0/TUAT_Hinoki-ryo_Dormitory.jpg/960px-TUAT_Hinoki-ryo_Dormitory.jpg',
    width: 960,
    height: 601,
    alt: '大学の学生寮の外観（東京農工大学 桧寮）',
    author: 'Doricono',
    license: 'CC BY 4.0',
    credit: 'Doricono · CC BY 4.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:TUAT_Hinoki-ryo_Dormitory.jpg',
    fetchedAt: '2026-12-26',
  },
  housingViewing: {
    url: 'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f0/Empty_Tokyo_apartment_with_tatami_2.jpg/960px-Empty_Tokyo_apartment_with_tatami_2.jpg',
    width: 960,
    height: 720,
    alt: '引き戸の向こうに四畳半の和室が見える、東京都内の集合住宅の室内',
    author: 'Douglas P. Perkins',
    license: 'CC BY-SA 3.0',
    credit: 'Douglas P. Perkins · CC BY-SA 3.0',
    sourceUrl: 'https://commons.wikimedia.org/wiki/File:Empty_Tokyo_apartment_with_tatami_2.jpg',
    fetchedAt: '2026-12-26',
  },
} satisfies Record<string, PostGuideImageAsset>;

export function resolveUniversityPhotos(
  record: UniversityVisualRecord | undefined,
  uniName: string
): PostGuideImageAsset[] {
  if (!record) return [];
  const approvedPhotos = [
    record.heroImage,
    ...(record.photos?.filter((photo) => photo.useInGuide) ?? []),
  ];
  const uniquePhotos = new Map<string, PostGuideImageAsset>();
  for (const photo of approvedPhotos) {
    if (photo?.url && !uniquePhotos.has(photo.url)) uniquePhotos.set(photo.url, photo);
  }
  return [...uniquePhotos.values()].map((photo, idx) => {
    const commonsFile = photo.url.match(/\/wikipedia\/commons\/(?:thumb\/)?[a-f0-9]\/[a-f0-9]{2}\/([^/?]+)/i)?.[1];
    return {
      url: photo.url,
      thumbUrl: photo.thumbUrl || photo.url,
      width: photo.width || 960,
      height: photo.height || 640,
      alt: photo.alt || `${uniName} キャンパス風景 ${idx + 1}`,
      author: photo.author,
      license: photo.license,
      credit: photo.author && photo.license
        ? `${photo.author} · ${photo.license}`
        : photo.credit || 'Wikimedia Commons',
      sourceUrl: photo.sourceUrl ?? (commonsFile ? `https://commons.wikimedia.org/wiki/File:${commonsFile}` : undefined),
      fetchedAt: photo.fetchedAt,
      aspect: photo.aspect,
    };
  });
}
