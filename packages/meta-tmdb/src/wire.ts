// TMDB v3 wire types: only the fields we read, all optional/nullable so a partial or odd response never breaks the
// mapper. test/wire.test-d.ts checks that the response types of the TMDB typings package (2.3.0, a root
// devDependency for that test only, never imported from src) are assignable to these.

export interface TmdbGenre { id?: number; name?: string }
export interface TmdbImage { file_path?: string | null; iso_639_1?: string | null; width?: number; height?: number }
export interface TmdbImages { backdrops?: TmdbImage[]; logos?: TmdbImage[]; posters?: TmdbImage[] }
export interface TmdbCast { name?: string; character?: string; profile_path?: string | null; order?: number }
export interface TmdbCrew { name?: string; job?: string }
export interface TmdbCredits { cast?: TmdbCast[]; crew?: TmdbCrew[] }
export interface TmdbVideo { key?: string; site?: string; type?: string; iso_639_1?: string | null }
export interface TmdbVideos { results?: TmdbVideo[] }
export interface TmdbExternalIds { imdb_id?: string | null }
export interface TmdbCreatedBy { name?: string }

interface TmdbDetailsBase {
  id: number; overview?: string | null; poster_path?: string | null; backdrop_path?: string | null; genres?: TmdbGenre[];
  vote_average?: number; vote_count?: number;
  credits?: TmdbCredits; images?: TmdbImages; external_ids?: TmdbExternalIds; videos?: TmdbVideos;
}
export interface TmdbMovieDetails extends TmdbDetailsBase {
  title?: string; original_title?: string; release_date?: string; runtime?: number | null; imdb_id?: string | null;
}
export interface TmdbTvDetails extends TmdbDetailsBase {
  name?: string; original_name?: string; first_air_date?: string; episode_run_time?: number[]; created_by?: TmdbCreatedBy[];
}

export interface TmdbMovieResult { id: number; title?: string; original_title?: string; release_date?: string }
export interface TmdbTvResult { id: number; name?: string; original_name?: string; first_air_date?: string }
export interface TmdbSearch<T> { results?: T[] }
export interface TmdbFindResult { movie_results?: TmdbMovieResult[]; tv_results?: TmdbTvResult[] }
