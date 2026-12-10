package com.haru.agent

import android.accessibilityservice.AccessibilityService
import android.accessibilityservice.GestureDescription
import android.content.ActivityNotFoundException
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Path
import android.graphics.Rect
import android.net.Uri
import android.os.Bundle
import android.util.Base64
import android.view.Display
import android.view.WindowManager
import android.view.accessibility.AccessibilityNodeInfo
import android.view.accessibility.AccessibilityNodeInfo.AccessibilityAction
import android.view.accessibility.AccessibilityWindowInfo
import java.io.ByteArrayOutputStream
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import kotlin.math.ceil
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * 화면 읽기(접근성 트리 → 텍스트 목록)와 실제 조작(탭, 입력, 스크롤, 스와이프, 앱 열기 등).
 *
 * 좌표계: 모델에게 보여주는 좌표는 "에이전트 좌표계"로, 실제 화면을 [scale] 배 줄인 것입니다.
 * 스크린샷도 같은 크기로 줄여서 보내므로 목록 좌표와 스크린샷 좌표가 항상 일치합니다.
 */
class ScreenController(private val svc: AgentService) {

    private class El(val node: AccessibilityNodeInfo, val rect: Rect)

    private val els = HashMap<Int, El>()
    private var truncated = false

    var screenW = 1080; private set
    var screenH = 2400; private set
    var scale = 1f; private set
    val agentW get() = (screenW * scale).roundToInt()
    val agentH get() = (screenH * scale).roundToInt()

    init {
        refreshMetrics()
    }

    private fun refreshMetrics() {
        val b = svc.getSystemService(WindowManager::class.java)!!.maximumWindowMetrics.bounds
        screenW = b.width()
        screenH = b.height()
        // 스크린샷 한 장이 약 1500 토큰 이하, 긴 변 1568px 이하가 되도록 축소
        var s = 1f
        while (s > 0.2f) {
            val tw = ceil(screenW * s / 28.0)
            val th = ceil(screenH * s / 28.0)
            if (tw * th <= 1500 && max(screenW, screenH) * s <= 1568) break
            s -= 0.01f
        }
        scale = s
    }

    private fun toAgent(v: Int) = (v * scale).roundToInt()
    private fun toScreen(v: Int) = (v / scale).roundToInt()

    // ───────────────────────── 화면 읽기 ─────────────────────────

    fun dump(): String {
        refreshMetrics()
        els.clear()
        truncated = false
        val sb = StringBuilder()
        sb.append("현재 앱: ").append(svc.currentPackage.ifEmpty { "알 수 없음" })
            .append(" | 좌표계 ").append(agentW).append('x').append(agentH).append('\n')

        val windows = try {
            svc.windows
        } catch (e: Exception) {
            emptyList()
        }
        var any = false
        for (w in windows.sortedByDescending { it.layer }) {
            val root = w.root ?: continue
            if (root.packageName?.toString() == svc.packageName) continue
            any = true
            val type = when (w.type) {
                AccessibilityWindowInfo.TYPE_APPLICATION -> "앱"
                AccessibilityWindowInfo.TYPE_INPUT_METHOD -> "키보드"
                AccessibilityWindowInfo.TYPE_SYSTEM -> "시스템"
                AccessibilityWindowInfo.TYPE_SPLIT_SCREEN_DIVIDER -> "분할화면"
                else -> "기타"
            }
            sb.append("── 창: ").append(type).append(" (").append(root.packageName).append(")\n")
            walk(root, 0, sb)
        }
        if (!any) {
            svc.rootInActiveWindow?.let { walk(it, 0, sb) }
        }
        if (els.isEmpty()) sb.append("(읽을 수 있는 요소가 없음 — 필요하면 screenshot 도구를 쓰세요)\n")
        if (truncated) sb.append("(요소가 너무 많아 일부 생략됨 — 스크롤하거나 screenshot 사용)\n")
        return sb.toString()
    }

    private fun walk(n: AccessibilityNodeInfo, depth: Int, sb: StringBuilder) {
        if (els.size >= MAX_ELEMENTS) {
            truncated = true
            return
        }
        if (!n.isVisibleToUser) return
        val r = Rect()
        n.getBoundsInScreen(r)
        if (r.width() <= 0 || r.height() <= 0) return

        val text = if (n.isShowingHintText) null else n.text?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        val desc = n.contentDescription?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        val hint = n.hintText?.toString()?.trim()?.takeIf { it.isNotEmpty() }
        val interesting = text != null || desc != null || n.isEditable || n.isClickable ||
            n.isLongClickable || n.isScrollable || n.isCheckable

        var childDepth = depth
        if (interesting) {
            val id = els.size + 1
            els[id] = El(n, Rect(r))
            sb.append("  ".repeat(min(depth, 8)))
            sb.append('[').append(id).append("] ").append(shortClass(n.className))
            if (text != null) sb.append(" \"").append(clip(text)).append('"')
            if (desc != null && desc != text) sb.append(" (").append(clip(desc)).append(')')
            if (hint != null && hint != text) sb.append(" {힌트: ").append(clip(hint)).append('}')
            n.viewIdResourceName?.substringAfter(":id/", "")?.takeIf { it.isNotEmpty() }
                ?.let { sb.append(" #").append(it) }
            val flags = ArrayList<String>(6)
            if (n.isClickable) flags += "click"
            if (n.isLongClickable) flags += "long"
            if (n.isEditable) flags += "edit"
            if (n.isScrollable) flags += "scroll"
            if (n.isCheckable) flags += if (n.isChecked) "checked" else "unchecked"
            if (n.isSelected) flags += "selected"
            if (n.isFocused) flags += "focused"
            if (n.isPassword) flags += "password"
            if (!n.isEnabled) flags += "disabled"
            if (flags.isNotEmpty()) sb.append(" [").append(flags.joinToString(",")).append(']')
            sb.append(" @(").append(toAgent(r.centerX())).append(',').append(toAgent(r.centerY())).append(")\n")
            childDepth = depth + 1
        }
        for (i in 0 until n.childCount) {
            val c = n.getChild(i) ?: continue
            walk(c, childDepth, sb)
        }
    }

    private fun shortClass(c: CharSequence?): String {
        val s = c?.toString()?.substringAfterLast('.') ?: return "View"
        return when (s) {
            "TextView", "AppCompatTextView", "MaterialTextView" -> "Text"
            "ImageView", "AppCompatImageView" -> "Image"
            "ImageButton", "AppCompatImageButton" -> "ImageButton"
            "EditText", "AppCompatEditText", "TextInputEditText", "AutoCompleteTextView" -> "Input"
            "FrameLayout", "LinearLayout", "RelativeLayout", "ConstraintLayout", "ViewGroup" -> "Box"
            else -> s
        }
    }

    private fun clip(s: String): String {
        val one = s.replace('\n', ' ')
        return if (one.length > 90) one.take(90) + "…" else one
    }

    fun label(id: Int): String {
        val el = els[id] ?: return "#$id"
        val n = el.node
        val t = n.text?.toString()?.takeIf { it.isNotBlank() }
            ?: n.contentDescription?.toString()?.takeIf { it.isNotBlank() }
            ?: n.hintText?.toString()?.takeIf { it.isNotBlank() }
            ?: shortClass(n.className)
        return "'" + clip(t).take(30) + "'"
    }

    private fun el(id: Int): El = els[id] ?: throw ToolError("요소 [$id]가 없어요. 최신 화면 목록의 번호를 쓰세요.")

    // ───────────────────────── 조작 ─────────────────────────

    fun tap(id: Int): String {
        val e = el(id)
        if (e.node.isClickable && e.node.isEnabled && e.node.performAction(AccessibilityNodeInfo.ACTION_CLICK)) {
            return "[$id] 탭함"
        }
        gestureTap(e.rect.centerX(), e.rect.centerY(), 60)
        return "[$id] 위치를 탭함"
    }

    fun tapXY(x: Int, y: Int): String {
        gestureTap(toScreen(x), toScreen(y), 60)
        return "($x,$y) 탭함"
    }

    fun longPress(id: Int?, x: Int?, y: Int?): String {
        if (id != null) {
            val e = el(id)
            if (e.node.isLongClickable && e.node.performAction(AccessibilityNodeInfo.ACTION_LONG_CLICK)) {
                return "[$id] 길게 누름"
            }
            gestureTap(e.rect.centerX(), e.rect.centerY(), 900)
            return "[$id] 위치를 길게 누름"
        }
        if (x == null || y == null) throw ToolError("id 또는 x,y가 필요해요")
        gestureTap(toScreen(x), toScreen(y), 900)
        return "($x,$y) 길게 누름"
    }

    fun swipe(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long): String {
        gestureLine(toScreen(x1), toScreen(y1), toScreen(x2), toScreen(y2), durationMs.coerceIn(80, 3000))
        return "스와이프함"
    }

    fun typeText(id: Int?, text: String, append: Boolean, submit: Boolean): String {
        var node: AccessibilityNodeInfo? = if (id != null) el(id).node else svc.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
        if (node == null) throw ToolError("선택된 입력칸이 없어요. 입력칸 id를 지정하세요.")
        if (!node.isEditable) {
            node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
            Thread.sleep(400)
            val focused = svc.findFocus(AccessibilityNodeInfo.FOCUS_INPUT)
            node = if (focused != null && focused.isEditable) focused else findEditable(node)
                ?: throw ToolError("입력할 수 있는 칸이 아니에요.")
        }
        val target: AccessibilityNodeInfo = node
        target.performAction(AccessibilityNodeInfo.ACTION_FOCUS)
        val current = if (append && !target.isShowingHintText) target.text?.toString() ?: "" else ""
        val args = Bundle()
        args.putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, current + text)
        if (!target.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, args)) throw ToolError("글자 입력에 실패했어요.")
        if (submit) {
            Thread.sleep(250)
            if (!target.performAction(AccessibilityAction.ACTION_IME_ENTER.id)) {
                return "입력함 (엔터는 실패 — 전송/검색 버튼을 직접 탭하세요)"
            }
            return "입력하고 엔터 누름"
        }
        return "입력함"
    }

    private fun findEditable(n: AccessibilityNodeInfo, depth: Int = 0): AccessibilityNodeInfo? {
        if (n.isEditable) return n
        if (depth > 6) return null
        for (i in 0 until n.childCount) {
            val c = n.getChild(i) ?: continue
            findEditable(c, depth + 1)?.let { return it }
        }
        return null
    }

    /** direction = 보고 싶은 쪽 (down이면 아래쪽 내용을 보기 위해 스크롤) */
    fun scroll(id: Int?, direction: String): String {
        val target: El? = if (id != null) el(id) else
            els.values.filter { it.node.isScrollable }.maxByOrNull { it.rect.width().toLong() * it.rect.height() }

        if (target != null) {
            var n: AccessibilityNodeInfo? = target.node
            var k = 0
            while (n != null && !n.isScrollable && k < 5) {
                n = n.parent; k++
            }
            if (n != null && n.isScrollable) {
                val act = when (direction) {
                    "down" -> AccessibilityAction.ACTION_SCROLL_DOWN
                    "up" -> AccessibilityAction.ACTION_SCROLL_UP
                    "left" -> AccessibilityAction.ACTION_SCROLL_LEFT
                    else -> AccessibilityAction.ACTION_SCROLL_RIGHT
                }
                if (n.performAction(act.id)) return "스크롤함 ($direction)"
                val fallback = if (direction == "down" || direction == "right")
                    AccessibilityNodeInfo.ACTION_SCROLL_FORWARD else AccessibilityNodeInfo.ACTION_SCROLL_BACKWARD
                if (n.performAction(fallback)) return "스크롤함 ($direction)"
            }
        }
        // 접근성 스크롤이 안 되면 손가락으로 쓸어넘기기
        val r = target?.rect ?: Rect(0, 0, screenW, screenH)
        val cx = r.centerX()
        val cy = r.centerY()
        when (direction) {
            "down" -> gestureLine(cx, r.top + r.height() * 3 / 4, cx, r.top + r.height() / 4, 350)
            "up" -> gestureLine(cx, r.top + r.height() / 4, cx, r.top + r.height() * 3 / 4, 350)
            "right" -> gestureLine(r.left + r.width() * 4 / 5, cy, r.left + r.width() / 5, cy, 300)
            else -> gestureLine(r.left + r.width() / 5, cy, r.left + r.width() * 4 / 5, cy, 300)
        }
        return "스와이프로 스크롤함 ($direction)"
    }

    fun pressKey(key: String): String {
        val action = when (key) {
            "back" -> AccessibilityService.GLOBAL_ACTION_BACK
            "home" -> AccessibilityService.GLOBAL_ACTION_HOME
            "recents" -> AccessibilityService.GLOBAL_ACTION_RECENTS
            "notifications" -> AccessibilityService.GLOBAL_ACTION_NOTIFICATIONS
            "quick_settings" -> AccessibilityService.GLOBAL_ACTION_QUICK_SETTINGS
            "lock_screen" -> AccessibilityService.GLOBAL_ACTION_LOCK_SCREEN
            "power_dialog" -> AccessibilityService.GLOBAL_ACTION_POWER_DIALOG
            else -> throw ToolError("알 수 없는 키: $key")
        }
        if (!svc.performGlobalAction(action)) throw ToolError("$key 실패")
        return "$key 누름"
    }

    fun openApp(name: String): String {
        val pm = svc.packageManager
        val launcher = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val apps = pm.queryIntentActivities(launcher, 0).map {
            it.loadLabel(pm).toString() to it.activityInfo.packageName
        }.distinctBy { it.second }
        fun norm(s: String) = s.lowercase().replace(" ", "")
        val q = norm(name)
        val hit = apps.firstOrNull { norm(it.first) == q }
            ?: apps.firstOrNull { norm(it.first).contains(q) }
            ?: apps.firstOrNull { q.contains(norm(it.first)) && it.first.length >= 2 }
            ?: apps.firstOrNull { it.second.lowercase().contains(q) }
        if (hit == null) {
            val list = apps.map { it.first }.sorted().joinToString(", ")
            throw ToolError("'$name' 앱을 찾지 못했어요. 설치된 앱: $list")
        }
        val intent = pm.getLaunchIntentForPackage(hit.second)
            ?: throw ToolError("${hit.first} 앱을 열 수 없어요")
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        svc.startActivity(intent)
        return "${hit.first} (${hit.second}) 열었음"
    }

    fun openUrl(url: String): String {
        val intent = if (url.startsWith("intent:")) Intent.parseUri(url, Intent.URI_INTENT_SCHEME)
        else Intent(Intent.ACTION_VIEW, Uri.parse(url))
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        try {
            svc.startActivity(intent)
        } catch (e: ActivityNotFoundException) {
            throw ToolError("이 링크를 열 앱이 없어요: $url")
        }
        return "$url 열었음"
    }

    @Volatile private var lastShotAt = 0L

    /** 스크린샷을 찍되 실패하면 null (보안 화면 등). 자동 첨부용. */
    fun tryScreenshot(): String? = try { screenshot(attempts = 1) } catch (e: Exception) {
        AgentLog.add("화면 이미지 못 찍음: ${e.message}"); null
    }

    /** 에이전트 좌표계 크기로 줄인 JPEG(base64). 실패하면 ToolError. */
    fun screenshot(attempts: Int = 3): String {
        // 떠 있는 버튼·진행 말풍선이 이미지에 찍히지 않게 잠깐 숨김
        svc.onMain { svc.setBubbleCaptureHidden(true) }
        try {
            Thread.sleep(90)
            return capture(attempts)
        } finally {
            svc.onMain { svc.setBubbleCaptureHidden(false) }
        }
    }

    private fun capture(attempts: Int): String {
        var lastErr = 0
        repeat(attempts) { attempt ->
            // 스크린샷은 1초에 한 번만 가능
            val wait = 1050 - (System.currentTimeMillis() - lastShotAt)
            if (wait > 0) Thread.sleep(wait)
            lastShotAt = System.currentTimeMillis()
            val latch = CountDownLatch(1)
            var bmp: Bitmap? = null
            svc.takeScreenshot(Display.DEFAULT_DISPLAY, svc.mainExecutor,
                object : AccessibilityService.TakeScreenshotCallback {
                    override fun onSuccess(result: AccessibilityService.ScreenshotResult) {
                        try {
                            val hb = result.hardwareBuffer
                            val hw = Bitmap.wrapHardwareBuffer(hb, result.colorSpace)
                            bmp = hw?.copy(Bitmap.Config.ARGB_8888, false)
                            hb.close()
                        } finally {
                            latch.countDown()
                        }
                    }

                    override fun onFailure(errorCode: Int) {
                        lastErr = errorCode
                        latch.countDown()
                    }
                })
            latch.await(5, TimeUnit.SECONDS)
            val b = bmp
            if (b != null) {
                val scaled = Bitmap.createScaledBitmap(b, agentW, agentH, true)
                val out = ByteArrayOutputStream()
                scaled.compress(Bitmap.CompressFormat.JPEG, 70, out)
                return Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
            }
        }
        throw ToolError("스크린샷 실패 (코드 $lastErr). 보안 화면(은행 앱 등)은 찍을 수 없어요.")
    }

    // ───────────────────────── 제스처 ─────────────────────────

    private fun gestureTap(x: Int, y: Int, durationMs: Long) {
        val p = Path().apply { moveTo(x.toFloat(), y.toFloat()) }
        dispatch(p, durationMs)
    }

    private fun gestureLine(x1: Int, y1: Int, x2: Int, y2: Int, durationMs: Long) {
        val p = Path().apply {
            moveTo(x1.toFloat(), y1.toFloat())
            lineTo(x2.toFloat(), y2.toFloat())
        }
        dispatch(p, durationMs)
    }

    private fun dispatch(path: Path, durationMs: Long) {
        val gesture = GestureDescription.Builder()
            .addStroke(GestureDescription.StrokeDescription(path, 0, durationMs))
            .build()
        val latch = CountDownLatch(1)
        var ok = false
        svc.onMain { svc.setBubbleTouchable(false) }
        svc.main.post {
            val sent = svc.dispatchGesture(gesture, object : AccessibilityService.GestureResultCallback() {
                override fun onCompleted(gestureDescription: GestureDescription?) {
                    ok = true; latch.countDown()
                }

                override fun onCancelled(gestureDescription: GestureDescription?) {
                    latch.countDown()
                }
            }, svc.main)
            if (!sent) latch.countDown()
        }
        latch.await(durationMs + 3000, TimeUnit.MILLISECONDS)
        svc.main.post { svc.setBubbleTouchable(true) }
        if (!ok) throw ToolError("터치 동작이 취소됐어요")
    }

    companion object {
        const val MAX_ELEMENTS = 350
    }
}
