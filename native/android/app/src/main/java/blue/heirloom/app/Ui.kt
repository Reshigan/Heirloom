package blue.heirloom.app

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.ScrollState
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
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

val Prose = TextStyle(fontFamily = FontFamily.Serif, fontSize = 19.sp, lineHeight = 30.sp, color = Bone)
val Quiet = Prose.copy(fontSize = 17.sp, lineHeight = 27.sp, color = BoneDim)
val Title = Prose.copy(fontSize = 32.sp, lineHeight = 38.sp)
val Subtitle = Prose.copy(fontSize = 23.sp)
val Label = TextStyle(fontFamily = FontFamily.Monospace, fontSize = 14.sp, lineHeight = 20.sp, letterSpacing = 1.6.sp, color = BoneDim)

/** The one page frame: dark ground, safe insets, a centred column that stops growing at 600dp. */
@Composable
fun Page(scroll: ScrollState = rememberScrollState(), content: @Composable ColumnScope.() -> Unit) {
    Box(
        Modifier.fillMaxSize().background(Ground).verticalScroll(scroll).windowInsetsPadding(WindowInsets.safeDrawing),
        contentAlignment = Alignment.TopCenter,
    ) {
        Column(Modifier.widthIn(max = 600.dp).fillMaxWidth().padding(horizontal = 24.dp, vertical = 28.dp), content = content)
    }
}

@Composable fun Gap(height: Int) = Spacer(Modifier.height(height.dp))

@Composable fun Heading(text: String, style: TextStyle = Title) =
    BasicText(text, Modifier.semantics { heading() }, style)

@Composable fun Small(text: String) = BasicText(text.uppercase(), style = Label)

/** Inline status in place of a toast. Announced by screen readers when it appears. */
@Composable fun Status(text: String) =
    BasicText(text, Modifier.padding(top = 16.dp).semantics { liveRegion = LiveRegionMode.Polite }, Quiet.copy(color = Warm))

@Composable fun Rule() = Box(Modifier.padding(top = 44.dp, bottom = 32.dp).fillMaxWidth().height(1.dp).background(Hairline))

enum class Kind { Solid, Ghost, Plain }

@Composable
fun Btn(text: String, modifier: Modifier = Modifier, kind: Kind = Kind.Solid, enabled: Boolean = true, style: TextStyle? = null, onClick: () -> Unit) {
    val shape = when (kind) {
        Kind.Solid -> Modifier.background(Warm).padding(horizontal = 20.dp, vertical = 14.dp)
        Kind.Ghost -> Modifier.border(1.dp, Bone.copy(alpha = 0.35f)).padding(horizontal = 20.dp, vertical = 14.dp)
        Kind.Plain -> Modifier.padding(vertical = 12.dp)
    }
    Box(
        modifier.alpha(if (enabled) 1f else 0.4f).heightIn(min = if (kind == Kind.Plain) 48.dp else 54.dp)
            .clickable(enabled = enabled, role = Role.Button, onClick = onClick).then(shape),
        contentAlignment = if (kind == Kind.Plain) Alignment.CenterStart else Alignment.Center,
    ) {
        BasicText(
            if (style == null) text.uppercase() else text,
            style = (style ?: Label.copy(fontSize = 15.sp)).copy(
                color = when (kind) { Kind.Solid -> Ground; Kind.Ghost -> Bone; Kind.Plain -> Warm },
                textAlign = if (kind == Kind.Plain) TextAlign.Start else TextAlign.Center,
            ),
        )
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
) {
    BasicText(label, Modifier.padding(bottom = 8.dp), Quiet)
    BasicTextField(
        value = value,
        onValueChange = { onChange(it.take(max)) },
        modifier = Modifier.fillMaxWidth().semantics { contentDescription = label },
        textStyle = Prose,
        singleLine = lines == 1,
        minLines = lines,
        cursorBrush = SolidColor(Warm),
        visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
        keyboardOptions = KeyboardOptions(
            keyboardType = if (password) KeyboardType.Password else keyboard,
            capitalization = if (password || keyboard != KeyboardType.Text) KeyboardCapitalization.None else capitalize,
            autoCorrectEnabled = !password && keyboard == KeyboardType.Text,
        ),
        decorationBox = { inner ->
            Box(
                Modifier.fillMaxWidth().heightIn(min = 52.dp).border(1.dp, Bone.copy(alpha = 0.35f)).padding(horizontal = 14.dp, vertical = 11.dp),
                contentAlignment = if (lines == 1) Alignment.CenterStart else Alignment.TopStart,
            ) {
                if (value.isEmpty() && hint.isNotEmpty()) BasicText(hint, style = Prose.copy(color = Bone.copy(alpha = 0.4f)))
                inner()
            }
        },
    )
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
