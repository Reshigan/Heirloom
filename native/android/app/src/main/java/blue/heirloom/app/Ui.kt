package blue.heirloom.app

import android.provider.Settings
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.CubicBezierEasing
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.LocalIndication
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.interaction.collectIsPressedAsState
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.ime
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.progressSemantics
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.BasicText
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.autofill.ContentType
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.BlendMode
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.CompositingStrategy
import androidx.compose.ui.draw.drawWithContent
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.semantics.error
import androidx.compose.foundation.Image
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.ExperimentalTextApi
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontVariation
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextDirection
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.em
import androidx.compose.ui.unit.sp

val Ground = Color(0xFF070D14)
val Bone = Color(0xFFF2E6D0)
/** The one second colour for words: solid, never bone at an opacity. 11.2:1 on the ground. */
val BoneDim = Color(0xFFCCC3B2)
/** Lines only, never words. */
val Hairline = Bone.copy(alpha = 0.22f)
/** Only a voice (its dot, the rings already heard) and the one filled button. Never words. */
val Warm = Color(0xFFE0A062)
/** The book's cover. Ink on it is [Ground]. */
val Paper = Color(0xFFF4ECDC)
/** The voice's dot on paper, on screen only. In print it is ink. */
val Brown = Color(0xFF8A4F1C)

// The brand faces ship in the app (res/font, SIL OFL). Fraunces is one variable
// file whose default weight is black, so the weight is always set.
@OptIn(ExperimentalTextApi::class) // the variable-font overload of Font
private fun fraunces(file: Int, style: FontStyle) =
    Font(file, FontWeight.Normal, style, variationSettings = FontVariation.Settings(FontVariation.weight(400)))
private val Fraunces = FontFamily(fraunces(R.font.fraunces, FontStyle.Normal), fraunces(R.font.fraunces_italic, FontStyle.Italic))
// Semibold is for the words on a button and for what a field is missing, as on the web: emphasis elsewhere is colour or Fraunces.
private val SourceSerif = FontFamily(
    Font(R.font.source_serif_4), Font(R.font.source_serif_4_it, style = FontStyle.Italic),
    Font(R.font.source_serif_4_semibold, FontWeight.SemiBold),
)
private val JetBrainsMono = FontFamily(Font(R.font.jetbrains_mono))

// Each line takes its direction from its own words, so a name written from right to
// left sits as its reader expects whatever language the phone is in.
val Prose = TextStyle(fontFamily = SourceSerif, fontSize = 19.sp, lineHeight = 29.sp, color = Bone, textDirection = TextDirection.Content)
val Quiet = Prose.copy(fontSize = 18.sp, lineHeight = 27.sp, color = BoneDim)
val Title = TextStyle(fontFamily = Fraunces, fontSize = 34.sp, lineHeight = 40.sp, color = Bone, textDirection = TextDirection.Content)
val Subtitle = Title.copy(fontSize = 26.sp, lineHeight = 32.sp)
/** A person's name on their own screen: the largest thing in the app. [NameWide] at 840 and wider. */
val Name = Title.copy(fontSize = 52.sp, lineHeight = 56.sp)
val NameWide = Title.copy(fontSize = 72.sp, lineHeight = 76.sp)
/** The recovery code, set to be copied by hand. */
val Code = TextStyle(fontFamily = JetBrainsMono, fontSize = 26.sp, lineHeight = 42.sp, letterSpacing = 1.4.sp, color = Bone, textDirection = TextDirection.Ltr)

// ── motion: rise, press, swap. Nothing else moves. ──────────────────────────

/** True when the system's animations are switched off. Then nothing moves or staggers; fades only. */
@Composable
fun reducedMotion(): Boolean {
    val resolver = LocalContext.current.contentResolver
    return remember { Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}

const val SWAP_MS = 180
private val RiseEasing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)

/** rise: the one entrance. Content fades in while moving up 12dp, all of it together. */
@Composable
fun Modifier.rise(): Modifier {
    val still = reducedMotion()
    // Saved, so a rotation or a fold does not play the entrance again.
    var seen by rememberSaveable { mutableStateOf(false) }
    val shown = remember { Animatable(if (seen) 1f else 0f) }
    LaunchedEffect(Unit) {
        shown.animateTo(1f, tween(360, easing = RiseEasing))
        seen = true
    }
    return graphicsLayer {
        alpha = shown.value
        translationY = if (still) 0f else (1f - shown.value) * 12.dp.toPx()
    }
}

/** A group of content that rises together. */
@Composable
fun Rise(content: @Composable ColumnScope.() -> Unit) = Column(Modifier.rise(), content = content)

/** swap: one state replacing another in place. */
@Composable
fun <T> Swap(state: T, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) =
    Crossfade(state, modifier, tween(SWAP_MS), label = "swap", content = content)

/**
 * The one page frame, over the water: safe insets, a centred column that stops growing at [max].
 * [foot] stays at the bottom edge, above the keyboard, whatever the page holds: the main button
 * of a first screen goes there, so a small phone shows it without scrolling.
 */
@Composable
fun Page(
    scroll: ScrollState = rememberScrollState(), max: Int = 600, top: Int = 28,
    foot: (@Composable ColumnScope.() -> Unit)? = null, content: @Composable ColumnScope.() -> Unit,
) {
    // Insets outside the scroll: content never slides under the status bar.
    Column(Modifier.fillMaxSize().windowInsetsPadding(WindowInsets.safeDrawing), horizontalAlignment = Alignment.CenterHorizontally) {
        // Over a pinned bar the page ends in a short fade, so a line part way under it is never cut in half.
        val under = if (foot == null) Modifier else Modifier.graphicsLayer { compositingStrategy = CompositingStrategy.Offscreen }.drawWithContent {
            drawContent()
            if (scroll.canScrollForward) drawRect(Brush.verticalGradient(listOf(Color.Black, Color.Transparent), size.height - FADE.dp.toPx(), size.height), blendMode = BlendMode.DstIn)
        }
        Box(Modifier.weight(1f).fillMaxWidth().then(under).verticalScroll(scroll), contentAlignment = Alignment.TopCenter) {
            // Over a pinned bar the page ends $UNDER_BAR lower: the fade's own height and 16 more, so the last thing on it comes whole above the bar.
            Column(Modifier.widthIn(max = max.dp).fillMaxWidth().padding(start = 24.dp, end = 24.dp, top = top.dp, bottom = if (foot == null) 28.dp else UNDER_BAR.dp), content = content)
        }
        if (foot != null) {
            Line()
            // Scrolls by itself only when the largest type makes it taller than the room left.
            Column(Modifier.widthIn(max = max.dp).fillMaxWidth().verticalScroll(rememberScrollState()).padding(horizontal = 24.dp, vertical = 12.dp), content = foot)
        }
    }
}

/** The fade over a pinned bar, and the room a page leaves under its last line because of it. */
private const val FADE = 40
private const val UNDER_BAR = FADE + 16

@Composable fun Gap(height: Int) = Spacer(Modifier.height(height.dp))

@Composable fun Heading(text: String, style: TextStyle = Title) =
    BasicText(text, Modifier.semantics { heading() }, style)

/** Inline status in place of a toast. Announced by screen readers when it appears. */
@Composable fun Status(text: String) =
    BasicText(text, Modifier.padding(top = 12.dp).semantics { liveRegion = LiveRegionMode.Polite }, Prose)

/**
 * What a screen's main button still needs. The button is never dimmed: tapping it with
 * something missing puts the cursor in that field, and the field says in words what it wants.
 * Fields are known by their labels.
 */
class Needs {
    private val fields = HashMap<String, FocusRequester>()
    var at by mutableStateOf<String?>(null); private set
    var words by mutableStateOf(""); private set
    fun focus(label: String) = fields.getOrPut(label) { FocusRequester() }
    fun of(label: String) = words.takeIf { at == label }
    fun clear(label: String) { if (at == label) at = null }

    /** Each want is: whether it is met, the label of its field, what to say if not. True when all are met. */
    fun met(vararg wants: Triple<Boolean, String, String>): Boolean {
        val want = wants.firstOrNull { !it.first }
        at = want?.second
        words = want?.third.orEmpty()
        // A checkbox takes no cursor: its words are still shown and announced.
        want?.let { runCatching { fields[it.second]?.requestFocus() } }
        return want == null
    }
}

/**
 * What a field or a checkbox is missing, directly under it. Announced when it appears, and kept in
 * view while the keyboard rises: the page would otherwise keep only the field above it on screen.
 */
@Composable private fun Missing(words: String?) {
    if (words == null) return
    val here = remember { BringIntoViewRequester() }
    var size by remember { mutableStateOf(IntSize.Zero) }
    val keyboard = WindowInsets.ime.getBottom(LocalDensity.current)
    val clear = with(LocalDensity.current) { UNDER_BAR.dp.toPx() } // past the fade over a pinned button
    LaunchedEffect(words, keyboard, size) { here.bringIntoView(Rect(0f, 0f, size.width.toFloat(), size.height + clear)) }
    BasicText(words, Modifier.padding(top = 8.dp).onSizeChanged { size = it }.bringIntoViewRequester(here).semantics { liveRegion = LiveRegionMode.Polite }, Prose.copy(fontWeight = FontWeight.SemiBold))
}

@Composable fun Rule() = Box(Modifier.padding(top = 40.dp, bottom = 28.dp).fillMaxWidth().height(1.dp).background(Hairline))

enum class Kind { Solid, Ghost, Plain }

/** Carries the share link for the walk-through test. Custom keys are not read out by screen readers. */
val ShareLink = SemanticsPropertyKey<String>("ShareLink")

/**
 * Solid is the one accent surface on a screen: always filled, never a dim outline, even
 * while it waits. Ghost is a bone outline. Plain is an underlined line of text. Every one
 * is at least 60 tall, for a hand that is not steady. [side] is the room beside a filled button's words.
 */
@Composable
fun Btn(
    text: String, modifier: Modifier = Modifier, kind: Kind = Kind.Solid, enabled: Boolean = true,
    style: TextStyle? = null, side: Int = 20, onClick: () -> Unit,
) {
    val shape = when {
        kind == Kind.Plain -> Modifier.padding(vertical = 12.dp)
        kind == Kind.Solid -> Modifier.background(Warm).padding(horizontal = side.dp, vertical = 14.dp)
        else -> Modifier.border(2.dp, if (enabled) Bone else BoneDim).padding(horizontal = 20.dp, vertical = 14.dp)
    }
    // press: 0.98 under a finger, and back.
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && !reducedMotion()) 0.98f else 1f, tween(180), label = "press")
    Box(
        modifier.graphicsLayer { scaleX = scale; scaleY = scale }.heightIn(min = 60.dp)
            .clickable(touch, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick).then(shape),
        contentAlignment = if (kind == Kind.Plain) Alignment.CenterStart else Alignment.Center,
    ) {
        Swap(text) { label ->
            BasicText(
                label,
                style = (style ?: if (kind == Kind.Plain) Quiet.copy(textDecoration = TextDecoration.Underline) else Prose.copy(fontSize = 20.sp, lineHeight = 26.sp, fontWeight = FontWeight.SemiBold)).copy(
                    color = if (kind == Kind.Solid) Ground else if (enabled) Bone else BoneDim,
                    textAlign = if (kind == Kind.Plain) TextAlign.Start else TextAlign.Center,
                ),
            )
        }
    }
}

@Composable
fun Field(
    label: String,
    value: String,
    onChange: (String) -> Unit,
    max: Int = 200,
    lines: Int = 1,
    hint: String = "",
    password: Boolean = false,
    keyboard: KeyboardType = KeyboardType.Text,
    capitalize: KeyboardCapitalization = KeyboardCapitalization.Sentences,
    autofill: ContentType? = null,
    needs: Needs? = null,
) {
    val missing = needs?.of(label)
    // Not saved: with the password showing, a restored screen would show it again unasked.
    var shown by remember { mutableStateOf(false) }
    val touch = remember { MutableInteractionSource() }
    val focused by touch.collectIsFocusedAsState()
    // The field under the cursor comes whole into view, clear of the fade over a pinned bar, and stays there as the keyboard rises.
    val here = remember { BringIntoViewRequester() }
    var box by remember { mutableStateOf(IntSize.Zero) }
    val ime = WindowInsets.ime.getBottom(LocalDensity.current)
    val clear = with(LocalDensity.current) { UNDER_BAR.dp.toPx() }
    // Not while it says what is missing: those words sit under it and bring themselves into view, and two requests would pull against each other.
    LaunchedEffect(focused, ime, box, missing) { if (focused && missing == null) here.bringIntoView(Rect(0f, 0f, box.width.toFloat(), box.height + clear)) }
    BasicText(label, Modifier.padding(bottom = 8.dp).clearAndSetSemantics {}, Quiet) // the field itself says it
    BasicTextField(
        value = value,
        onValueChange = { needs?.clear(label); onChange(it.take(max)) },
        modifier = Modifier.fillMaxWidth().then(if (needs != null) Modifier.focusRequester(needs.focus(label)) else Modifier).semantics {
            contentDescription = label
            if (autofill != null) contentType = autofill
            if (missing != null) error(missing)
        },
        textStyle = Prose,
        singleLine = lines == 1,
        minLines = lines,
        cursorBrush = SolidColor(Bone),
        interactionSource = touch,
        visualTransformation = if (password && !shown) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (password) KeyboardType.Password else keyboard,
            capitalization = if (password || keyboard !in listOf(KeyboardType.Text, KeyboardType.Ascii)) KeyboardCapitalization.None else capitalize,
            autoCorrectEnabled = !password && keyboard == KeyboardType.Text,
        ),
        decorationBox = { inner ->
            Box(
                // The border turns to full bone, and thicker, under the cursor.
                Modifier.fillMaxWidth().heightIn(min = 60.dp).onSizeChanged { box = it }.bringIntoViewRequester(here).border(if (focused) 3.dp else 2.dp, if (focused) Bone else BoneDim)
                    .padding(horizontal = 14.dp, vertical = 14.dp),
                contentAlignment = if (lines == 1) Alignment.CenterStart else Alignment.TopStart,
            ) {
                if (value.isEmpty() && hint.isNotEmpty()) BasicText(hint, style = Prose.copy(color = BoneDim), maxLines = lines, overflow = TextOverflow.Ellipsis) // a narrow phone does not grow the box for it
                Box(Modifier.fillMaxWidth(), propagateMinConstraints = true) { inner() } // the whole width, so a name written from the right starts at the right
            }
        },
    )
    Missing(missing)
    if (password) Btn(if (shown) "Hide password" else "Show password", kind = Kind.Plain) { shown = !shown }
}

@Composable
fun Check(checked: Boolean, text: String, needs: Needs? = null, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 60.dp).toggleable(checked, role = Role.Checkbox, onValueChange = { needs?.clear(text); onChange(it) }),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(26.dp).border(2.dp, if (checked) Bone else BoneDim).padding(6.dp).background(if (checked) Bone else Color.Transparent))
        BasicText(text, Modifier.padding(start = 14.dp), Quiet)
    }
    Missing(needs?.of(text))
}

/** The thin progress line that stands in for a spinner. */
@Composable
fun ProgressLine() {
    val at by rememberInfiniteTransition(label = "line").animateFloat(
        initialValue = -0.3f, targetValue = 1f,
        animationSpec = infiniteRepeatable(tween(1400, easing = LinearEasing), RepeatMode.Restart), label = "at",
    )
    Box(
        Modifier.padding(vertical = 16.dp).fillMaxWidth().height(1.dp).background(Hairline).progressSemantics().drawBehind {
            val start = (at * size.width).coerceAtLeast(0f)
            val end = ((at + 0.3f) * size.width).coerceAtMost(size.width)
            drawRect(Bone, Offset(start, 0f), Size((end - start).coerceAtLeast(0f), size.height))
        },
    )
}

/**
 * The name: Fraunces 400, tracked -0.01em, always bone. The mark beside it is 1.25 cap heights across and half
 * a cap height away, centred on the capitals. Fraunces' capitals are 0.7 of its size.
 */
@Composable fun Wordmark() {
    val cap = with(LocalDensity.current) { (24.sp * 0.7f).toDp() }
    Row {
        // Hangs a tenth of itself under the baseline, so its middle is the middle of the H.
        Image(painterResource(R.drawable.mark_small), null, Modifier.size(cap * 1.25f).alignBy { (it.measuredHeight * 0.9f).toInt() })
        Spacer(Modifier.width(cap * 0.5f))
        BasicText("Heirloom", Modifier.alignByBaseline(), Subtitle.copy(fontSize = 24.sp, letterSpacing = (-0.01).em))
    }
    Gap(24)
}

@Composable fun Back(enabled: Boolean = true, onClick: () -> Unit) = Btn("Back", kind = Kind.Plain, enabled = enabled, onClick = onClick)

val Italic = FontStyle.Italic
