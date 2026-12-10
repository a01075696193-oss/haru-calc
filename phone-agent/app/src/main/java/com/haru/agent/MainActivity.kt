package com.haru.agent

import android.app.Activity
import android.app.AlertDialog
import android.content.Intent
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.os.Bundle
import android.provider.Settings
import android.text.InputType
import android.view.ViewGroup
import android.widget.Button
import android.widget.CheckBox
import android.widget.EditText
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import android.widget.Toast

/** 처음 한 번 하는 설정: 데이터 사용 동의, API 키, 접근성 서비스 켜기 */
class MainActivity : Activity() {

    private lateinit var consentStatus: TextView
    private lateinit var consentButton: Button
    private lateinit var keyStatus: TextView
    private lateinit var a11yStatus: TextView
    private lateinit var logView: TextView
    private lateinit var usageView: TextView

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(40))
            setBackgroundColor(Mova.BG)
        }
        fun h(t: String) = TextView(this).apply {
            text = t
            textSize = 18f
            setTextColor(Mova.INK)
            setTypeface(typeface, Typeface.BOLD)
            setPadding(0, dp(18), 0, dp(6))
        }.also { col.addView(it) }
        fun p(t: String) = TextView(this).apply {
            text = t
            textSize = 14f
            setTextColor(Mova.MUTED)
            setLineSpacing(0f, 1.2f)
        }.also { col.addView(it) }
        fun b(t: String, onClick: () -> Unit) = Button(this).apply {
            text = t
            isAllCaps = false
            textSize = 14f
            setTextColor(Mova.INK)
            stateListAnimator = null
            background = GradientDrawable().apply {
                setColor(Mova.CARD); cornerRadius = dp(12).toFloat(); setStroke(dp(1), Mova.LINE)
            }
            setOnClickListener { onClick() }
        }.also {
            col.addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(46)).apply { topMargin = dp(8) })
        }

        TextView(this).apply {
            text = "설정"
            textSize = 26f
            setTextColor(Mova.INK)
            setTypeface(typeface, Typeface.BOLD)
        }.also { col.addView(it) }
        p("mova ai는 Claude Haiku 5.5로 폰을 직접 조작해서 일을 해 줘요.")

        h("API 사용량")
        usageView = p("")
        p("이 폰에서 보낸 요청의 토큰 수로 계산한 추정치예요. 남은 크레딧(잔액)은 일반 API 키로는 조회가 안 돼서 Console에서 확인해야 해요.")
        b("Console에서 정확한 사용량·잔액 보기") {
            runCatching { startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://console.anthropic.com/settings/billing"))) }
        }

        h("1. 데이터 사용 안내 및 동의")
        p(DISCLOSURE)
        consentStatus = p("")
        consentButton = b("") {
            if (Prefs.consent(this)) {
                Prefs.setConsent(this, false)
                // 동의를 철회하면 접근성 서비스도 스스로 끔
                AgentService.instance?.disableSelf()
                Toast.makeText(this, "동의를 철회하고 접근성 서비스를 껐어요", Toast.LENGTH_LONG).show()
            } else {
                Prefs.setConsent(this, true)
                AgentService.instance?.refreshBubble()
                Toast.makeText(this, "동의했어요", Toast.LENGTH_SHORT).show()
            }
            refresh()
        }

        h("2. Claude API 키")
        keyStatus = p("")
        val keyInput = EditText(this).apply {
            hint = "sk-ant-..."
            inputType = InputType.TYPE_CLASS_TEXT or InputType.TYPE_TEXT_VARIATION_PASSWORD
        }
        col.addView(keyInput)
        b("키 저장") {
            val k = keyInput.text.toString().trim()
            if (k.isEmpty()) {
                Toast.makeText(this, "키를 입력하세요", Toast.LENGTH_SHORT).show()
            } else {
                Prefs.setApiKey(this, k)
                keyInput.setText("")
                Toast.makeText(this, "저장했어요", Toast.LENGTH_SHORT).show()
                refresh()
            }
        }
        b("API 키 발급 페이지 열기") {
            startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://console.anthropic.com/settings/keys")))
        }

        h("3. 접근성 서비스 켜기")
        a11yStatus = p("")
        p("설정 > 접근성 > 설치된 앱 > mova ai 를 켜세요.\n" +
            "‘제한된 설정’이라며 안 켜지면: 아래 ‘앱 정보 열기’ → 오른쪽 위 ⋮ → ‘제한된 설정 허용’ 후 다시 시도하세요.")
        b("접근성 설정 열기") {
            if (!Prefs.consent(this)) {
                AlertDialog.Builder(this)
                    .setTitle("먼저 동의가 필요해요")
                    .setMessage(DISCLOSURE)
                    .setPositiveButton("동의하고 계속") { _, _ ->
                        Prefs.setConsent(this, true)
                        refresh()
                        startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                    }
                    .setNegativeButton("취소", null)
                    .show()
            } else {
                startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
            }
        }
        b("앱 정보 열기") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }

        h("옵션")
        CheckBox(this).apply {
            text = "화면 이미지도 AI에게 보여 주기 (더 정확해요, 요청당 토큰 조금 더)"
            isChecked = Prefs.seeScreen(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setSeeScreen(this@MainActivity, v) }
        }.also { col.addView(it) }
        CheckBox(this).apply {
            text = "답을 소리 내어 읽기"
            isChecked = Prefs.speak(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setSpeak(this@MainActivity, v) }
        }.also { col.addView(it) }
        CheckBox(this).apply {
            text = "비서가 되물으면 채팅 창 다시 띄우기"
            isChecked = Prefs.followUp(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setFollowUp(this@MainActivity, v) }
        }.also { col.addView(it) }
        CheckBox(this).apply {
            text = "화면에 떠 있는 mova 버튼 (누르면 채팅 창, 실행 중엔 멈춤)"
            isChecked = Prefs.bubble(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setBubble(this@MainActivity, v)
                AgentService.instance?.refreshBubble()
            }
        }.also { col.addView(it) }
        p("팁: 기본 디지털 어시스턴트 앱을 ‘mova ai’로 정하면(설정 > 앱 > 기본 앱) 홈 버튼/전원 버튼 길게 누르기로 바로 부를 수 있어요. 기기에 따라 지원되지 않을 수 있어요.")

        h("사용")
        b("빠른 채팅 창 열기") {
            if (Setup.ready(this)) {
                startActivity(Intent(this, ListenActivity::class.java))
                finish()
            } else {
                Toast.makeText(this, "1~3단계를 먼저 완료하세요", Toast.LENGTH_SHORT).show()
            }
        }
        b("대화 기억 지우기") {
            AgentService.instance?.agent?.reset()
            Toast.makeText(this, "새 대화로 시작해요", Toast.LENGTH_SHORT).show()
        }

        h("실행 기록")
        b("새로고침") { refresh() }
        logView = TextView(this).apply {
            textSize = 12f
            setTextIsSelectable(true)
            typeface = Typeface.MONOSPACE
        }
        col.addView(logView)

        val scroll = ScrollView(this).apply { addView(col) }
        setContentView(scroll)
        fitSystemBars(scroll)
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    private fun refresh() {
        val agreed = Prefs.consent(this)
        consentStatus.text = if (agreed) "✅ 동의함" else "❌ 아직 동의 안 함 — 동의해야 비서를 쓸 수 있어요"
        consentButton.text = if (agreed) "동의 철회 (접근성 서비스도 꺼짐)" else "위 내용에 동의합니다"
        keyStatus.text = if (Setup.hasKey(this)) "✅ 저장됨 (새 키를 넣으면 바뀌어요)" else "❌ 아직 없음 — console.anthropic.com 에서 발급"
        a11yStatus.text = if (Setup.hasService()) "✅ 켜져 있음" else "❌ 꺼져 있음"
        usageView.text = "${Usage.summary(this)}\n지금까지 합계 약 ${Usage.fmt(Usage.totalUsd(this))}"
        usageView.setTextColor(Mova.INK)
        logView.text = AgentLog.text().ifEmpty { "(아직 기록 없음)" }
    }

    companion object {
        const val DISCLOSURE =
            "mova ai는 접근성 서비스(AccessibilityService) API를 사용합니다.\n\n" +
                "• 읽는 정보: 명령을 실행하는 동안 화면에 보이는 글자, 버튼 이름, 입력칸 내용 등 화면 구성 정보. " +
                "그리고 화면 이미지(스크린샷). 비밀번호 칸은 가려진 상태(●●●)로만 보이고, 은행 앱 같은 보안 화면은 이미지가 찍히지 않습니다. 이미지는 아래 옵션에서 끌 수 있습니다.\n" +
                "• 하는 일: 사용자가 말한 명령을 수행하기 위해 탭, 글자 입력, 스크롤, 뒤로 가기, 앱 열기를 대신합니다.\n" +
                "• 전송: 명령과 그때의 화면 정보·이미지는 명령 처리를 위해 Anthropic(Claude API)으로 전송됩니다. " +
                "명령을 실행하지 않을 때는 화면 내용을 읽거나 보내지 않습니다 (지금 열린 앱 이름만 기기 안에서 확인).\n" +
                "• 저장: API 키와 설정은 이 폰의 앱 전용 저장소에만 저장되며, API 키는 Anthropic API 호출에만 쓰입니다.\n" +
                "• 언제든 이 화면에서 동의를 철회하거나 접근성 설정에서 서비스를 끌 수 있습니다."
    }
}
