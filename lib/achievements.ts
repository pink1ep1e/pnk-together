type Completed = { key: string; kind: string; seriesKey: string | null; season: number | null; episode: number | null };
export type Achievement = {
  id: string;
  art: "hourglass" | "trophy" | "flame" | "clap" | "series" | "cinema";
  title: string;
  goal: string;
  earned: boolean;
};

const popularFilms = new Set(["tt0133093", "tt0816692", "tt1375666"]);
const popularSeries = [["anime:42897", 13], ["anime:54856", 13]] as const;

export function viewingAchievements(seconds: number, longest: number, completed: Completed[]): Achievement[] {
  const movies = completed.filter((item) => item.kind === "movie").length;
  const episodes = completed.filter((item) => item.kind === "episode").length;
  const videos = completed.filter((item) => item.kind === "video").length;
  const seriesFinished = popularSeries.some(([key, count]) => {
    const episodes = completed.filter((item) => item.seriesKey === key && item.season === 1 && item.episode != null &&
      item.episode >= 1 && item.episode <= count);
    return new Set(episodes.map((item) => item.episode)).size === count;
  });
  return [
    { id: "first-watch", art: "hourglass", title: "Начало просмотра", goal: "10 минут просмотра", earned: seconds >= 600 },
    { id: "hour", art: "hourglass", title: "Первый час", goal: "1 час просмотра", earned: seconds >= 3_600 },
    { id: "evenings", art: "hourglass", title: "Вечера у экрана", goal: "10 часов просмотра", earned: seconds >= 36_000 },
    { id: "marathon", art: "trophy", title: "Киномарафон", goal: "100 часов просмотра", earned: seconds >= 360_000 },
    { id: "three-days", art: "flame", title: "Вошло в привычку", goal: "3 дня просмотра подряд", earned: longest >= 3 },
    { id: "week", art: "flame", title: "Неделя подряд", goal: "7 дней просмотра подряд", earned: longest >= 7 },
    { id: "month", art: "flame", title: "Месяц у экрана", goal: "30 дней просмотра подряд", earned: longest >= 30 },
    { id: "first-film", art: "cinema", title: "Первый сеанс", goal: "Досмотреть 1 фильм", earned: movies >= 1 },
    { id: "five-films", art: "cinema", title: "Любитель кино", goal: "Досмотреть 5 фильмов", earned: movies >= 5 },
    { id: "twenty-films", art: "cinema", title: "Киноман", goal: "Досмотреть 20 фильмов", earned: movies >= 20 },
    { id: "first-episode", art: "series", title: "Первая серия", goal: "Досмотреть 1 серию", earned: episodes >= 1 },
    { id: "five-episodes", art: "series", title: "Ещё одну серию", goal: "Досмотреть 5 серий", earned: episodes >= 5 },
    { id: "twenty-episodes", art: "series", title: "Сериальный марафон", goal: "Досмотреть 20 серий", earned: episodes >= 20 },
    { id: "ten-titles", art: "clap", title: "После титров", goal: "Досмотреть 10 фильмов или серий", earned: movies + episodes >= 10 },
    { id: "fifty-titles", art: "trophy", title: "Орден зрителя", goal: "Досмотреть 50 фильмов или серий", earned: movies + episodes >= 50 },
    { id: "ten-videos", art: "clap", title: "Видеоподборка", goal: "Досмотреть 10 отдельных видео", earned: videos >= 10 },
    { id: "horimiya", art: "series", title: "До финальной серии", goal: "Досмотреть «Хоримию» или «Хоримию: Кусочек»", earned: seriesFinished },
    { id: "popular-film", art: "trophy", title: "На большом экране", goal: "Досмотреть «Матрицу», «Интерстеллар» или «Начало»", earned: completed.some((item) => popularFilms.has(item.key)) },
  ];
}
