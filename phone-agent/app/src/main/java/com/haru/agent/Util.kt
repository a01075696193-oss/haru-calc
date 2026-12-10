package com.haru.agent

import android.content.Context
import android.content.SharedPreferences
import android.util.Log
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/** 앱 설정 (API 키는 앱 전용 저장소에만 보관됩니다). */
object Prefs {
    private fun sp(ctx: Context): SharedPreferences =
        ctx.getSharedPreferences("haru_agent", Context.MODE_PRIVATE)

    /** 화면 정보 사용·전송에 대한 사용자 동의 (접근성 서비스를 켜기 전에 받음) */
    fun consent(ctx: Context): Boolean = sp(ctx).getBoolean("consent_v1", false)
    fun setConsent(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("consent_v1", v).apply()

    fun apiKey(ctx: Context): String = sp(ctx).getString("api_key", "") ?: ""
    fun setApiKey(ctx: Context, v: String) = sp(ctx).edit().putString("api_key", v.trim()).apply()

    /** 답을 소리 내어 읽어 줄지 */
    fun speak(ctx: Context): Boolean = sp(ctx).getBoolean("speak", false)
    fun setSpeak(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("speak", v).apply()

    /** 비서가 질문으로 끝나면 자동으로 다시 듣기 */
    fun followUp(ctx: Context): Boolean = sp(ctx).getBoolean("follow_up", true)
    fun setFollowUp(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("follow_up", v).apply()

    /** 매 단계 화면 이미지(스크린샷)도 AI에게 보여 주기 */
    fun seeScreen(ctx: Context): Boolean = sp(ctx).getBoolean("see_screen", true)
    fun setSeeScreen(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("see_screen", v).apply()

    /** 화면 위 떠 있는 마이크 버튼 표시 */
    fun bubble(ctx: Context): Boolean = sp(ctx).getBoolean("bubble", true)
    fun setBubble(ctx: Context, v: Boolean) = sp(ctx).edit().putBoolean("bubble", v).apply()
}

object Setup {
    fun hasConsent(ctx: Context) = Prefs.consent(ctx)
    fun hasKey(ctx: Context) = Prefs.apiKey(ctx).isNotBlank()
    fun hasService() = AgentService.instance != null
    fun ready(ctx: Context) = hasConsent(ctx) && hasKey(ctx) && hasService()
}

/** 화면에서 볼 수 있는 간단한 실행 기록 */
object AgentLog {
    private const val MAX = 300
    private val lines = ArrayDeque<String>()
    private val fmt = SimpleDateFormat("HH:mm:ss", Locale.KOREA)

    @Synchronized
    fun add(msg: String) {
        Log.i("HaruAgent", msg)
        lines.addLast("${fmt.format(Date())}  $msg")
        while (lines.size > MAX) lines.removeFirst()
    }

    @Synchronized
    fun text(): String = lines.reversed().joinToString("\n")

    @Synchronized
    fun clear() = lines.clear()
}

class ToolError(msg: String) : Exception(msg)
