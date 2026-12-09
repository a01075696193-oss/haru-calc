package com.haru.agent

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.graphics.Typeface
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

/** 처음 한 번 하는 설정: API 키, 마이크 권한, 접근성 서비스 켜기 */
class MainActivity : Activity() {

    private lateinit var keyStatus: TextView
    private lateinit var micStatus: TextView
    private lateinit var a11yStatus: TextView
    private lateinit var logView: TextView

    private fun dp(v: Int) = (v * resources.displayMetrics.density).toInt()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val col = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(20), dp(20), dp(20), dp(40))
        }
        fun h(t: String) = TextView(this).apply {
            text = t
            textSize = 18f
            setTypeface(typeface, Typeface.BOLD)
            setPadding(0, dp(18), 0, dp(6))
        }.also { col.addView(it) }
        fun p(t: String) = TextView(this).apply {
            text = t
            textSize = 14f
            setTextColor(0xFF555555.toInt())
        }.also { col.addView(it) }
        fun b(t: String, onClick: () -> Unit) = Button(this).apply {
            text = t
            setOnClickListener { onClick() }
        }.also { col.addView(it, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)) }

        TextView(this).apply {
            text = "하루 비서"
            textSize = 26f
            setTypeface(typeface, Typeface.BOLD)
        }.also { col.addView(it) }
        p("앱을 켜고 말하면 Claude(Haiku 5.5)가 폰을 직접 조작해서 일을 해 줘요. 아래 3단계를 한 번만 해 주세요.")

        h("1. Claude API 키")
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

        h("2. 마이크 권한")
        micStatus = p("")
        b("마이크 권한 허용") { requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), 1) }

        h("3. 접근성 서비스 켜기")
        a11yStatus = p("")
        p("설정 > 접근성 > 설치된 앱 > 하루 비서 를 켜세요.\n" +
            "‘제한된 설정’이라며 안 켜지면: 아래 ‘앱 정보 열기’ → 오른쪽 위 ⋮ → ‘제한된 설정 허용’ 후 다시 시도하세요.")
        b("접근성 설정 열기") { startActivity(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS)) }
        b("앱 정보 열기") {
            startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:$packageName")))
        }

        h("옵션")
        CheckBox(this).apply {
            text = "답을 소리 내어 읽기"
            isChecked = Prefs.speak(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setSpeak(this@MainActivity, v) }
        }.also { col.addView(it) }
        CheckBox(this).apply {
            text = "비서가 질문하면 자동으로 다시 듣기"
            isChecked = Prefs.followUp(this@MainActivity)
            setOnCheckedChangeListener { _, v -> Prefs.setFollowUp(this@MainActivity, v) }
        }.also { col.addView(it) }
        CheckBox(this).apply {
            text = "화면에 떠 있는 마이크 버튼 (누르면 듣기, 실행 중엔 멈춤)"
            isChecked = Prefs.bubble(this@MainActivity)
            setOnCheckedChangeListener { _, v ->
                Prefs.setBubble(this@MainActivity, v)
                AgentService.instance?.refreshBubble()
            }
        }.also { col.addView(it) }
        p("팁: 기본 디지털 어시스턴트 앱을 ‘하루 비서’로 정하면(설정 > 앱 > 기본 앱) 홈 버튼/전원 버튼 길게 누르기로 바로 부를 수 있어요. 기기에 따라 지원되지 않을 수 있어요.")

        h("사용")
        b("🎤 지금 말하기") {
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

        setContentView(ScrollView(this).apply { addView(col) })
    }

    override fun onResume() {
        super.onResume()
        refresh()
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        refresh()
    }

    private fun refresh() {
        keyStatus.text = if (Setup.hasKey(this)) "✅ 저장됨 (새 키를 넣으면 바뀌어요)" else "❌ 아직 없음 — console.anthropic.com 에서 발급"
        micStatus.text = if (Setup.hasMic(this)) "✅ 허용됨" else "❌ 아직 허용 안 됨"
        a11yStatus.text = if (Setup.hasService()) "✅ 켜져 있음" else "❌ 꺼져 있음"
        logView.text = AgentLog.text().ifEmpty { "(아직 기록 없음)" }
    }
}
