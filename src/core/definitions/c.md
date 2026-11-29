# c Cognitive Mapping

## alert
status: enabled
regex: `(?<![\w$])(?:throw|raise|panic|assert|error|Error|Exception)(?![\w$])`
examples: ["assert","error"]
style: {"color": "#ff0055", "fontWeight": "900", "backgroundColor": "rgba(255, 0, 85, 0.15)", "textDecoration": "underline solid #ff0055 2px"}

## logic
status: enabled
regex: `(?<![=!])==(?!=)|(?<![!])!=(?!=)|&&|\|\||<=|>=|[<>:]|(?<!\?)\?(?!\?)|!(?!=)`
examples: ["==","!=","&&"]
style: {"color": "#00f2ff", "fontWeight": "bold", "backgroundColor": "rgba(0, 242, 255, 0.1)", "border": "1px solid rgba(0, 242, 255, 0.2)", "borderRadius": "2px"}

## mutation
status: enabled
regex: `\+\+|--|>>=|<<=|(?<![+*/%&|^\-])[+*/%&|^\-]=|(?<![=!?<>+\-*/%&|^])=(?![=>])`
examples: ["+=","="]
style: {"color": "#ff8c00", "backgroundColor": "rgba(255, 140, 0, 0.08)", "fontWeight": "600"}

## guards
status: enabled
regex: `(?<![\w$])(?:if|else|switch|case|default|for|while|do|return|break|continue|goto)(?![\w$])`
examples: ["if","else","switch","case","default","for","while","do","return","break","continue","goto"]
style: {"color": "#34d399", "fontWeight": "bold", "backgroundColor": "rgba(52, 211, 153, 0.12)"}

## interface
status: enabled
regex: `(?<![\w$])(?:typedef)(?![\w$])`
examples: ["typedef"]
style: {"color": "#fbbf24", "fontWeight": "bold", "backgroundColor": "rgba(251, 191, 36, 0.15)", "textDecoration": "underline solid rgba(251, 191, 36, 0.4) 2px"}

## native
status: enabled
regex: `(?<![\w$])(?:int|char|float|double|void|size_t|bool|long|short|unsigned|signed)(?![\w$])`
examples: ["int","char","float","double","void","size_t","bool","long","short","unsigned","signed"]
style: {"color": "#38bdf8", "fontWeight": "600", "opacity": 1.0}

## prototype
status: enabled
regex: `(?<![\w$])(?:sizeof)(?![\w$])`
examples: ["sizeof"]
style: {"color": "#818cf8", "fontStyle": "italic", "fontWeight": "800"}

## structural
status: enabled
regex: `(?<![\w$])(?:struct|union|enum|extern)(?![\w$])|#[ \t]*(?:include|define|ifdef|ifndef|endif|else|elif|pragma)\b`
examples: ["struct","union","enum","extern","#include","#define"]
style: {"color": "#f472b6", "fontWeight": "bold", "backgroundColor": "rgba(244, 114, 182, 0.15)", "border": "1px solid #f472b6"}

## anchor
status: enabled
regex: `(?<![\w$])(?:const|static|true|false|NULL)(?![\w$])`
examples: ["const","static","true","false","NULL"]
style: {"color": "#ffffff", "backgroundColor": "#3f3f46", "border": "1px solid #52525b", "borderRadius": "3px", "fontWeight": "900"}

## internal
status: enabled
regex: `(\b_[a-zA-Z0-9_]+)`
style: {"color": "#a855f7", "fontStyle": "italic", "opacity": 0.6}





## danger
status: enabled
regex: `\b(?:malloc|free|realloc|memcpy|strcpy|sprintf|gets|system|remove|unlink)\b(?=\s*\()`
examples: ["free(ptr)","strcpy(dst, src)","system(command)"]
style: {"color":"#ff4d4d","fontWeight":"bold","textDecoration":"underline"}


## functions
status: enabled
regex: `(?<![\w$])(?!(?:if|for|while|switch|catch|with|assert|return|throw|sizeof|typeof)\b)[A-Za-z_$][\w$]*(?=\s*\()`
examples: ["render()", "calculate(value)"]
style: {"color":"#fbbf24","fontWeight":"600"}
