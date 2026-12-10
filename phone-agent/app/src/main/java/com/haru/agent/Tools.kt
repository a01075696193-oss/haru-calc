package com.haru.agent

import com.anthropic.core.JsonValue
import com.anthropic.models.messages.Tool

/** 도구 실행 결과. refresh=true면 실행 후의 새 화면 목록을 함께 돌려줍니다. */
data class ToolOut(
    val text: String,
    val imageB64: String? = null,
    val error: Boolean = false,
    val refresh: Boolean = true,
)

/** Claude가 쓸 수 있는 폰 조작 도구 정의와 실행기 */
object Tools {

    private fun prop(type: String, desc: String, extra: Map<String, Any> = emptyMap()): Map<String, Any> =
        mapOf("type" to type, "description" to desc) + extra

    private fun tool(name: String, desc: String, props: Map<String, Map<String, Any>>, required: List<String> = emptyList()): Tool {
        val p = Tool.InputSchema.Properties.builder()
        props.forEach { (k, v) -> p.putAdditionalProperty(k, JsonValue.from(v)) }
        return Tool.builder()
            .name(name)
            .description(desc)
            .inputSchema(Tool.InputSchema.builder().properties(p.build()).required(required).build())
            .build()
    }

    private val idProp = prop("integer", "화면 목록의 요소 번호 [id]")
    private val xProp = prop("integer", "x 좌표 (화면 목록/스크린샷과 같은 좌표계)")
    private val yProp = prop("integer", "y 좌표 (화면 목록/스크린샷과 같은 좌표계)")

    val defs: List<Tool> = listOf(
        tool(
            "tap",
            "요소를 탭합니다. 가능하면 id를 쓰고, 목록에 없는 곳(스크린샷에서 본 위치)만 x,y를 쓰세요.",
            mapOf("id" to idProp, "x" to xProp, "y" to yProp),
        ),
        tool(
            "long_press",
            "요소나 좌표를 길게 누릅니다 (메뉴 열기, 선택 모드 등).",
            mapOf("id" to idProp, "x" to xProp, "y" to yProp),
        ),
        tool(
            "type_text",
            "입력칸에 글자를 씁니다. id가 없으면 현재 선택된 입력칸에 씁니다. 기본은 기존 내용을 지우고 새로 씁니다.",
            mapOf(
                "id" to idProp,
                "text" to prop("string", "입력할 글자"),
                "append" to prop("boolean", "true면 기존 내용 뒤에 덧붙임"),
                "submit" to prop("boolean", "true면 입력 후 키보드의 엔터/검색/전송 키를 누름"),
            ),
            listOf("text"),
        ),
        tool(
            "scroll",
            "목록이나 페이지를 스크롤합니다. direction은 보고 싶은 쪽입니다 (down = 아래쪽 내용 보기). id가 없으면 화면에서 가장 큰 스크롤 영역을 씁니다.",
            mapOf(
                "direction" to prop("string", "up, down, left, right", mapOf("enum" to listOf("up", "down", "left", "right"))),
                "id" to idProp,
            ),
            listOf("direction"),
        ),
        tool(
            "swipe",
            "손가락으로 (x1,y1)에서 (x2,y2)로 쓸어넘깁니다. 스크롤로 안 되는 경우(사진 넘기기, 슬라이더, 잠금 해제 등)에만 쓰세요.",
            mapOf(
                "x1" to prop("integer", "시작 x"), "y1" to prop("integer", "시작 y"),
                "x2" to prop("integer", "끝 x"), "y2" to prop("integer", "끝 y"),
                "duration_ms" to prop("integer", "걸리는 시간(ms), 기본 300"),
            ),
            listOf("x1", "y1", "x2", "y2"),
        ),
        tool(
            "press_key",
            "시스템 버튼을 누릅니다.",
            mapOf(
                "key" to prop(
                    "string", "누를 버튼",
                    mapOf("enum" to listOf("back", "home", "recents", "notifications", "quick_settings", "lock_screen", "power_dialog")),
                ),
            ),
            listOf("key"),
        ),
        tool(
            "open_app",
            "설치된 앱을 이름으로 엽니다 (예: 카카오톡, 유튜브, 설정, 카메라). 홈 화면에서 아이콘을 찾는 것보다 빠릅니다. 못 찾으면 설치된 앱 목록을 돌려줍니다.",
            mapOf("name" to prop("string", "앱 이름")),
            listOf("name"),
        ),
        tool(
            "open_url",
            "링크나 인텐트를 엽니다: https:// 웹페이지, tel:번호 (전화 앱에 번호 입력), sms:번호?body=내용 (문자 작성), geo:0,0?q=장소 (지도 검색), market://details?id=패키지, intent: URI 등.",
            mapOf("url" to prop("string", "열 주소")),
            listOf("url"),
        ),
        tool(
            "screenshot",
            "현재 화면을 이미지로 봅니다. 화면 목록이 비었거나 부족할 때(게임, 지도, 사진, 웹뷰, 아이콘만 있는 버튼)만 쓰세요.",
            emptyMap(),
        ),
        tool(
            "get_screen",
            "현재 화면 목록을 다시 읽습니다 (로딩을 기다린 뒤 등).",
            emptyMap(),
        ),
        tool(
            "wait",
            "로딩이 끝날 때까지 기다립니다.",
            mapOf("seconds" to prop("number", "기다릴 초 (최대 10)")),
            listOf("seconds"),
        ),
    )

    private fun int(a: Map<String, Any?>, k: String): Int? = (a[k] as? Number)?.toInt()
    private fun bool(a: Map<String, Any?>, k: String): Boolean = a[k] as? Boolean ?: false
    private fun str(a: Map<String, Any?>, k: String): String =
        a[k]?.toString() ?: throw ToolError("'$k' 값이 필요해요")

    /** 오버레이에 보여줄 짧은 설명 */
    fun describe(name: String, a: Map<String, Any?>, screen: ScreenController): String {
        val target = int(a, "id")?.let { screen.label(it) } ?: "(${int(a, "x")},${int(a, "y")})"
        return when (name) {
            "tap" -> "👆 탭: $target"
            "long_press" -> "👆 길게 누르기: $target"
            "type_text" -> "⌨️ 입력: ${a["text"]}"
            "scroll" -> "↕️ 스크롤: ${a["direction"]}"
            "swipe" -> "👉 스와이프"
            "press_key" -> "🔘 ${a["key"]}"
            "open_app" -> "📱 앱 열기: ${a["name"]}"
            "open_url" -> "🔗 열기: ${a["url"]}"
            "screenshot" -> "📸 화면 보는 중"
            "get_screen" -> "👀 화면 읽는 중"
            "wait" -> "⏳ 기다리는 중"
            else -> name
        }
    }

    fun run(svc: AgentService, name: String, a: Map<String, Any?>): ToolOut {
        val s = svc.screen
        return when (name) {
            "tap" -> {
                val id = int(a, "id")
                val r = if (id != null) s.tap(id) else {
                    val x = int(a, "x") ?: throw ToolError("id 또는 x,y가 필요해요")
                    val y = int(a, "y") ?: throw ToolError("id 또는 x,y가 필요해요")
                    s.tapXY(x, y)
                }
                settle(900); ToolOut(r)
            }
            "long_press" -> {
                val r = s.longPress(int(a, "id"), int(a, "x"), int(a, "y"))
                settle(900); ToolOut(r)
            }
            "type_text" -> {
                val r = s.typeText(int(a, "id"), str(a, "text"), bool(a, "append"), bool(a, "submit"))
                settle(700); ToolOut(r)
            }
            "scroll" -> {
                val r = s.scroll(int(a, "id"), str(a, "direction"))
                settle(700); ToolOut(r)
            }
            "swipe" -> {
                val r = s.swipe(
                    int(a, "x1") ?: 0, int(a, "y1") ?: 0, int(a, "x2") ?: 0, int(a, "y2") ?: 0,
                    (int(a, "duration_ms") ?: 300).toLong(),
                )
                settle(700); ToolOut(r)
            }
            "press_key" -> {
                val r = s.pressKey(str(a, "key"))
                settle(900); ToolOut(r)
            }
            "open_app" -> {
                val r = s.openApp(str(a, "name"))
                settle(2000); ToolOut(r)
            }
            "open_url" -> {
                val r = s.openUrl(str(a, "url"))
                settle(2000); ToolOut(r)
            }
            "screenshot" -> ToolOut("스크린샷 (${s.agentW}x${s.agentH})", imageB64 = s.screenshot())
            "get_screen" -> ToolOut("현재 화면")
            "wait" -> {
                val sec = ((a["seconds"] as? Number)?.toDouble() ?: 1.0).coerceIn(0.2, 10.0)
                Thread.sleep((sec * 1000).toLong())
                ToolOut("${sec}초 기다림")
            }
            else -> ToolOut("알 수 없는 도구: $name", error = true, refresh = false)
        }
    }

    private fun settle(ms: Long) = Thread.sleep(ms)
}
