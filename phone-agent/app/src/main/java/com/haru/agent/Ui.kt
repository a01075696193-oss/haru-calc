package com.haru.agent

import android.app.Activity
import android.view.View
import android.view.WindowInsets
import kotlin.math.max

/**
 * 상태바·내비게이션 바·키보드에 화면이 가려지지 않게 여백을 줍니다.
 * (Android 15부터는 앱이 화면 끝까지 그려지므로 직접 여백을 줘야 함)
 */
fun Activity.fitSystemBars(root: View, includeTop: Boolean = true) {
    window.setDecorFitsSystemWindows(false)
    root.setOnApplyWindowInsetsListener { v, insets ->
        val bars = insets.getInsets(WindowInsets.Type.systemBars())
        val ime = insets.getInsets(WindowInsets.Type.ime())
        v.setPadding(bars.left, if (includeTop) bars.top else 0, bars.right, max(bars.bottom, ime.bottom))
        WindowInsets.CONSUMED
    }
    root.requestApplyInsets()
}

/** 채팅 기록 (앱이 켜져 있는 동안 유지). 떠 있는 버튼으로 시킨 일도 여기에 남습니다. */
object ChatStore {
    enum class Who { USER, BOT }

    data class Msg(val who: Who, val text: String)

    private val msgs = mutableListOf<Msg>()

    @Synchronized
    fun add(who: Who, text: String) {
        msgs += Msg(who, text)
        while (msgs.size > 200) msgs.removeAt(0)
    }

    @Synchronized
    fun all(): List<Msg> = msgs.toList()

    @Synchronized
    fun clear() = msgs.clear()
}

/** mova 색 (따뜻한 크림 + 짙은 먹색) */
object Mova {
    val BG = 0xFFFDF8F2.toInt()
    val SURFACE = 0xFFF4EDE4.toInt()
    val CARD = 0xFFFFFCF8.toInt()
    val INK = 0xFF323131.toInt()
    val MUTED = 0xFF8E8780.toInt()
    val LINE = 0xFFE9E1D6.toInt()
    val DISABLED = 0xFFD9D1C6.toInt()
}

/** 최대 높이가 있는 스크롤 (빠른 채팅 창의 최근 대화용) */
class MaxHeightScrollView(ctx: android.content.Context, private val maxH: Int) : android.widget.ScrollView(ctx) {
    override fun onMeasure(widthMeasureSpec: Int, heightMeasureSpec: Int) {
        super.onMeasure(widthMeasureSpec, View.MeasureSpec.makeMeasureSpec(maxH, View.MeasureSpec.AT_MOST))
    }
}

/**
 * API 사용 요금 추정 (이 폰에서 보낸 요청의 토큰 수 × Haiku 5.5 단가).
 * 계정 잔액은 일반 API 키로는 조회할 수 없어서, 정확한 금액은 Console에서 확인해야 해요.
 */
object Usage {
    // Haiku 5.5, 1M 토큰당 달러 (프롬프트 10만 토큰 이하 기준, 넘으면 5배)
    private const val IN = 0.10
    private const val OUT = 0.50
    private const val CACHE_WRITE = 0.125
    private const val CACHE_READ = 0.01

    private fun sp(ctx: android.content.Context) =
        ctx.getSharedPreferences("mova_usage", android.content.Context.MODE_PRIVATE)

    private fun month() = java.text.SimpleDateFormat("yyyyMM", java.util.Locale.US).format(java.util.Date())

    @Synchronized
    fun record(ctx: android.content.Context, input: Long, output: Long, cacheWrite: Long, cacheRead: Long) {
        val mult = if (input + cacheWrite + cacheRead > 100_000) 5.0 else 1.0
        val usd = mult * (input * IN + output * OUT + cacheWrite * CACHE_WRITE + cacheRead * CACHE_READ) / 1_000_000.0
        val nano = (usd * 1e9).toLong()
        val p = sp(ctx)
        val m = month()
        val monthNano = if (p.getString("month", "") == m) p.getLong("month_nano", 0) else 0
        p.edit()
            .putString("month", m)
            .putLong("month_nano", monthNano + nano)
            .putLong("month_req", (if (p.getString("month", "") == m) p.getLong("month_req", 0) else 0) + 1)
            .putLong("total_nano", p.getLong("total_nano", 0) + nano)
            .apply()
    }

    fun monthUsd(ctx: android.content.Context): Double {
        val p = sp(ctx)
        return if (p.getString("month", "") == month()) p.getLong("month_nano", 0) / 1e9 else 0.0
    }

    fun monthRequests(ctx: android.content.Context): Long {
        val p = sp(ctx)
        return if (p.getString("month", "") == month()) p.getLong("month_req", 0) else 0
    }

    fun totalUsd(ctx: android.content.Context) = sp(ctx).getLong("total_nano", 0) / 1e9

    fun fmt(usd: Double): String = when {
        usd == 0.0 -> "$0"
        usd < 0.01 -> "$" + String.format(java.util.Locale.US, "%.4f", usd)
        else -> "$" + String.format(java.util.Locale.US, "%.2f", usd)
    }

    fun summary(ctx: android.content.Context) =
        "이번 달 약 ${fmt(monthUsd(ctx))} · 요청 ${monthRequests(ctx)}번"
}
