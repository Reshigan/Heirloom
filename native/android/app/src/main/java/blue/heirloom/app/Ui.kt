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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.SemanticsPropertyKey
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.contentType
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.text
import androidx.compose.ui.text.AnnotatedString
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

val Ground = Color(0xFF070D14)
val Bone = Color(0xFFF2E6D0)
val BoneDim = Bone.copy(alpha = 0.72f)
val Hairline = Bone.copy(alpha = 0.11f)
val Warm = Color(0xFFE0A062)

// The brand faces ship in the app (res/font, SIL OFL). Fraunces is one variable
// file whose default weight is black, so the weight is always set.
@OptIn(ExperimentalTextApi::class) // the variable-font overload of Font
private fun fraunces(file: Int, style: FontStyle) =
    Font(file, FontWeight.Normal, style, variationSettings = FontVariation.Settings(FontVariation.weight(400)))
private val Fraunces = FontFamily(fraunces(R.font.fraunces, FontStyle.Normal), fraunces(R.font.fraunces_italic, FontStyle.Italic))
// No bold face ships: emphasis is colour or Fraunces.
private val SourceSerif = FontFamily(Font(R.font.source_serif_4), Font(R.font.source_serif_4_it, style = FontStyle.Italic))
private val JetBrainsMono = FontFamily(Font(R.font.jetbrains_mono))

val Prose = TextStyle(fontFamily = SourceSerif, fontSize = 19.sp, lineHeight = 30.sp, color = Bone)
val Quiet = Prose.copy(fontSize = 17.sp, lineHeight = 27.sp, color = BoneDim)
val Title = TextStyle(fontFamily = Fraunces, fontSize = 32.sp, lineHeight = 38.sp, color = Bone)
val Subtitle = Title.copy(fontSize = 24.sp, lineHeight = 30.sp)
/** The relative's name on their answer: the largest thing in the app. [NameWide] at 840 and wider. */
val Name = Title.copy(fontSize = 64.sp, lineHeight = 68.sp)
val NameWide = Title.copy(fontSize = 96.sp, lineHeight = 100.sp)
/** The book's cover title. */
val Cover = Title.copy(fontSize = 44.sp, lineHeight = 50.sp)
val Label = TextStyle(fontFamily = JetBrainsMono, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = 1.6.sp, color = BoneDim)
/** Times and the link: mono, not letterspaced. */
val Mono = Label.copy(fontSize = 15.sp, lineHeight = 22.sp, letterSpacing = 0.sp)

// ── motion: rise, press, swap. Nothing else moves. ──────────────────────────

/** True when the system's animations are switched off. Then nothing moves or staggers; fades only. */
@Composable
fun reducedMotion(): Boolean {
    val resolver = LocalContext.current.contentResolver
    return remember { Settings.Global.getFloat(resolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) == 0f }
}

const val SWAP_MS = 240
private val RiseEasing = CubicBezierEasing(0.16f, 1f, 0.3f, 1f)

/** rise: content enters by fading in while moving up 12dp. Items in a group pass 0, 1, 2… and follow 70 ms apart. */
@Composable
fun Modifier.rise(order: Int = 0): Modifier {
    val still = reducedMotion()
    // Saved, so a rotation or a fold does not play the entrance again.
    var seen by rememberSaveable { mutableStateOf(false) }
    val shown = remember { Animatable(if (seen) 1f else 0f) }
    LaunchedEffect(Unit) {
        shown.animateTo(1f, tween(420, if (still) 0 else order * 70, RiseEasing))
        seen = true
    }
    return graphicsLayer {
        alpha = shown.value
        translationY = if (still) 0f else (1f - shown.value) * 12.dp.toPx()
    }
}

/** A group of content that rises together. */
@Composable
fun Rise(order: Int = 0, content: @Composable ColumnScope.() -> Unit) = Column(Modifier.rise(order), content = content)

/** swap: one state replacing another in place. */
@Composable
fun <T> Swap(state: T, modifier: Modifier = Modifier, content: @Composable (T) -> Unit) =
    Crossfade(state, modifier, tween(SWAP_MS), label = "swap", content = content)

/** The one page frame: dark ground, safe insets, a centred column that stops growing at [max]. */
@Composable
fun Page(scroll: ScrollState = rememberScrollState(), max: Int = 600, content: @Composable ColumnScope.() -> Unit) {
    Box(
        // Insets outside the scroll: content never slides under the status bar.
        Modifier.fillMaxSize().background(Ground).windowInsetsPadding(WindowInsets.safeDrawing).verticalScroll(scroll),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(Modifier.widthIn(max = max.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 28.dp), content = content)
    }
}

@Composable fun Gap(height: Int) = Spacer(Modifier.height(height.dp))

@Composable fun Heading(text: String, style: TextStyle = Title) =
    BasicText(text, Modifier.semantics { heading() }, style)

/** Drawn in capitals, but read out as it was written: a screen reader may spell capitals letter by letter. */
fun Modifier.saidAs(written: String) = clearAndSetSemantics { text = AnnotatedString(written) }

@Composable fun Small(text: String, color: Color = BoneDim) =
    BasicText(text.uppercase(), Modifier.saidAs(text), Label.copy(color = color))

/** The three steps, numbered in mono. Shown where there is nothing yet. */
@Composable
fun Steps() {
    listOf("Ask one question.", "They tap the link and talk.", "Their voice is kept for your family, encrypted.").forEachIndexed { i, line ->
        Row(Modifier.padding(top = if (i == 0) 0.dp else 10.dp).semantics(mergeDescendants = true) {}) {
            BasicText("${i + 1}", Modifier.width(30.dp).alignByBaseline(), Mono)
            BasicText(line, Modifier.alignByBaseline(), Quiet)
        }
    }
}

/** Inline status in place of a toast. Announced by screen readers when it appears. */
@Composable fun Status(text: String) =
    BasicText(text, Modifier.padding(top = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, Quiet.copy(color = Warm))

@Composable fun Rule() = Box(Modifier.padding(top = 44.dp, bottom = 32.dp).fillMaxWidth().height(1.dp).background(Hairline))

enum class Kind { Solid, Ghost, Plain }

/** Carries the share link for the walk-through test. Custom keys are not read out by screen readers. */
val ShareLink = SemanticsPropertyKey<String>("ShareLink")

/**
 * Solid is the one accent surface on a screen. Ghost is a bone outline. Plain is a quiet
 * text action in dim bone. A disabled button keeps a readable label, and Solid becomes an outline.
 */
@Composable
fun Btn(
    text: String, modifier: Modifier = Modifier, kind: Kind = Kind.Solid, enabled: Boolean = true,
    style: TextStyle? = null, color: Color? = null, onClick: () -> Unit,
) {
    val shape = when {
        kind == Kind.Plain -> Modifier.padding(vertical = 12.dp)
        kind == Kind.Solid && enabled -> Modifier.background(Warm).padding(horizontal = 20.dp, vertical = 14.dp)
        else -> Modifier.border(1.dp, Bone.copy(alpha = 0.4f)).padding(horizontal = 20.dp, vertical = 14.dp)
    }
    // press: 0.97 under a finger, and back.
    val touch = remember { MutableInteractionSource() }
    val pressed by touch.collectIsPressedAsState()
    val scale by animateFloatAsState(if (pressed && !reducedMotion()) 0.97f else 1f, tween(120), label = "press")
    Box(
        modifier.graphicsLayer { scaleX = scale; scaleY = scale }.heightIn(min = if (kind == Kind.Plain) 48.dp else 54.dp)
            .clickable(touch, LocalIndication.current, enabled = enabled, role = Role.Button, onClick = onClick).then(shape),
        contentAlignment = if (kind == Kind.Plain) Alignment.CenterStart else Alignment.Center,
    ) {
        Swap(text) { label ->
            BasicText(
                if (style == null) label.uppercase() else label,
                Modifier.saidAs(label),
                style = (style ?: Label.copy(fontSize = 15.sp)).copy(
                    color = when {
                        !enabled -> if (kind == Kind.Plain) Bone.copy(alpha = 0.45f) else BoneDim
                        color != null -> color
                        kind == Kind.Solid -> Ground
                        kind == Kind.Ghost -> Bone
                        else -> BoneDim
                    },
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
) {
    // Not saved: with the password showing, a restored screen would show it again unasked.
    var shown by remember { mutableStateOf(false) }
    val touch = remember { MutableInteractionSource() }
    val focused by touch.collectIsFocusedAsState()
    BasicText(label, style = Quiet)
    BasicTextField(
        value = value,
        onValueChange = { onChange(it.take(max)) },
        modifier = Modifier.fillMaxWidth().semantics {
            contentDescription = label
            if (autofill != null) contentType = autofill
        },
        textStyle = Prose,
        singleLine = lines == 1,
        minLines = lines,
        cursorBrush = SolidColor(Warm),
        interactionSource = touch,
        visualTransformation = if (password && !shown) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (password) KeyboardType.Password else keyboard,
            capitalization = if (password || keyboard != KeyboardType.Text) KeyboardCapitalization.None else capitalize,
            autoCorrectEnabled = !password && keyboard == KeyboardType.Text,
        ),
        decorationBox = { inner ->
            Box(
                // An underline, not a box. It turns full bone, and thicker, under the cursor.
                Modifier.fillMaxWidth().heightIn(min = 48.dp).drawBehind {
                    val thick = (if (focused) 2 else 1).dp.toPx()
                    drawRect(if (focused) Bone else Bone.copy(alpha = 0.4f), Offset(0f, size.height - thick), Size(size.width, thick))
                }.padding(vertical = 9.dp),
                contentAlignment = if (lines == 1) Alignment.CenterStart else Alignment.TopStart,
            ) {
                if (value.isEmpty() && hint.isNotEmpty()) BasicText(hint, style = Prose.copy(color = Bone.copy(alpha = 0.5f)))
                inner()
            }
        },
    )
    if (password) Btn(if (shown) "Hide password" else "Show password", kind = Kind.Plain) { shown = !shown }
}

@Composable
fun Check(checked: Boolean, text: String, onChange: (Boolean) -> Unit) {
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).toggleable(checked, role = Role.Checkbox, onValueChange = onChange),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Box(Modifier.size(26.dp).border(1.dp, if (checked) Warm else BoneDim).padding(5.dp).background(if (checked) Warm else Color.Transparent))
        BasicText(text, Modifier.padding(start = 14.dp), Quiet)
    }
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
            drawRect(Warm, Offset(start, 0f), Size((end - start).coerceAtLeast(0f), size.height))
        },
    )
}

val Italic = FontStyle.Italic
