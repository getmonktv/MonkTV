package tv.monk.watchnext

import android.content.ContentResolver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import androidx.tvprovider.media.tv.TvContractCompat
import androidx.tvprovider.media.tv.TvContractCompat.WatchNextPrograms
import androidx.tvprovider.media.tv.WatchNextProgram
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

/** One card of the app's Continue watching row (LauncherItem in packages/platform/src/types.ts). Catalog data only. */
class Item : Record {
  @Field val id: String = ""
  /** monktv://title/<id>: the app's own activity gets it back through Linking. */
  @Field val link: String = ""
  @Field val kind: String = "movie"
  @Field val next: Boolean = false
  @Field val title: String = ""
  @Field val description: String? = null
  @Field val season: Int? = null
  @Field val episode: Int? = null
  @Field val backdrop: String? = null
  @Field val poster: String? = null
  /** Seconds. */
  @Field val position: Double? = null
  @Field val duration: Double? = null
  /** Epoch ms. */
  @Field val at: Long = 0
}

/**
 * Android TV's Watch Next row (Google TV: Continue watching) mirrors the app's Continue watching: one program per title,
 * kept by its catalog id (the internal provider id), updated in place, deleted when the app's row no longer has it.
 * A program the user removed from the launcher stays removed until the title is watched again (a newer `at`). The
 * provider only returns this app's own programs. Linked in TV builds only (app.config.js); a no-op on phones.
 */
class WatchNextModule : Module() {
  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("WatchNext")

    Constant("supported") { supported(context) }

    AsyncFunction("publish") { items: List<Item> ->
      val ctx = context
      if (supported(ctx)) synchronized(this@WatchNextModule) { publish(ctx, items) }
    }
  }

  private fun supported(ctx: Context): Boolean =
    Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
      ctx.packageManager.hasSystemFeature(PackageManager.FEATURE_LEANBACK) &&
      ctx.packageManager.resolveContentProvider(TvContractCompat.AUTHORITY, 0) != null

  private fun publish(ctx: Context, items: List<Item>) {
    val resolver = ctx.contentResolver
    val existing = HashMap<String, WatchNextProgram>()
    resolver.query(WatchNextPrograms.CONTENT_URI, null, null, null, null)?.use { c ->
      while (c.moveToNext()) {
        val p = WatchNextProgram.fromCursor(c)
        val id = p.internalProviderId
        // Not one of ours, or a duplicate: gone.
        if (id == null || existing.containsKey(id)) delete(resolver, p) else existing[id] = p
      }
    }
    val wanted = items.mapTo(HashSet()) { it.id }
    for ((id, p) in existing) if (id !in wanted) delete(resolver, p)
    val activity = ctx.packageManager.getLeanbackLaunchIntentForPackage(ctx.packageName)?.component
      ?: ctx.packageManager.getLaunchIntentForPackage(ctx.packageName)?.component
      ?: return
    for (item in items) {
      val old = existing[item.id]
      if (old != null && !old.isBrowsable && old.lastEngagementTimeUtcMillis >= item.at) continue
      val values = program(item, Intent(Intent.ACTION_VIEW, Uri.parse(item.link)).setComponent(activity)).toContentValues()
      if (old != null && old.isBrowsable) {
        guarded { resolver.update(TvContractCompat.buildWatchNextProgramUri(old.id), values, null, null) }
      } else {
        if (old != null) delete(resolver, old)
        guarded { resolver.insert(WatchNextPrograms.CONTENT_URI, values) }
      }
    }
  }

  private fun delete(resolver: ContentResolver, p: WatchNextProgram) {
    guarded { resolver.delete(TvContractCompat.buildWatchNextProgramUri(p.id), null, null) }
  }

  /** One row the launcher's provider refuses (a launcher bug, a row it just dropped) leaves the others in step. */
  private inline fun guarded(call: () -> Unit) {
    try {
      call()
    } catch (_: RuntimeException) {
    }
  }

  private fun program(item: Item, open: Intent): WatchNextProgram {
    val b = WatchNextProgram.Builder()
    b.setWatchNextType(if (item.next) WatchNextPrograms.WATCH_NEXT_TYPE_NEXT else WatchNextPrograms.WATCH_NEXT_TYPE_CONTINUE)
      .setLastEngagementTimeUtcMillis(item.at)
      .setInternalProviderId(item.id)
      .setIntentUri(Uri.parse(open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK).toUri(Intent.URI_INTENT_SCHEME)))
    b.setType(if (item.kind == "episode") WatchNextPrograms.TYPE_TV_EPISODE else WatchNextPrograms.TYPE_MOVIE)
      .setTitle(item.title)
    item.description?.let { b.setDescription(it) }
    item.season?.let { b.setSeasonNumber(it) }
    item.episode?.let { b.setEpisodeNumber(it) }
    val backdrop = item.backdrop
    val poster = item.poster
    if (backdrop != null) {
      b.setPosterArtUri(Uri.parse(backdrop)).setPosterArtAspectRatio(WatchNextPrograms.ASPECT_RATIO_16_9)
    } else if (poster != null) {
      b.setPosterArtUri(Uri.parse(poster)).setPosterArtAspectRatio(WatchNextPrograms.ASPECT_RATIO_2_3)
    }
    item.duration?.let { b.setDurationMillis((it * 1000).toInt()) }
    item.position?.let { b.setLastPlaybackPositionMillis((it * 1000).toInt()) }
    return b.build()
  }
}
