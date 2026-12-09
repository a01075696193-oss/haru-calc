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
