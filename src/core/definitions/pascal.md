# Pascal Cognitive Mapping

## alert
status: enabled
regex: `\b(?:raise|halt)\b`
examples: ["raise Exception.Create","Halt(1)"]
style: {"color":"#ff0055","fontWeight":"900","backgroundColor":"rgba(255, 0, 85, 0.15)","textDecoration":"underline solid #ff0055 2px"}

## logic
status: enabled
regex: `<>|<=|>=|[=<>]|\b(?:and|or|not)\b`
examples: ["=","<>","and"]
style: {"color":"#00f2ff","fontWeight":"bold","backgroundColor":"rgba(0, 242, 255, 0.1)","border":"1px solid rgba(0, 242, 255, 0.2)","borderRadius":"2px"}

## mutation
status: enabled
regex: `:=|\b(?:inc|dec|new|dispose)\b`
examples: [":=","Inc(Count)","Dispose(Node)"]
style: {"color":"#ff8c00","backgroundColor":"rgba(255, 140, 0, 0.08)","fontWeight":"600"}

## guards
status: enabled
regex: `\b(?:if|then|else|case|for|while|repeat|until|break|continue|exit|try|except|finally)\b`
examples: ["if","repeat","except"]
style: {"color":"#34d399","fontWeight":"bold","backgroundColor":"rgba(52, 211, 153, 0.12)"}

## anchor
status: enabled
regex: `\b(?:const|var|true|false|nil)\b`
examples: ["const","var","nil"]
style: {"color":"#ffffff","backgroundColor":"#3f3f46","border":"1px solid #52525b","borderRadius":"3px","fontWeight":"900"}

## interface
status: enabled
regex: `\b(?:procedure|function|interface|implementation)\b`
examples: ["procedure","function"]
style: {"color":"#fbbf24","fontWeight":"bold"}

## native
status: enabled
regex: `\b(?:integer|cardinal|smallint|longint|int64|byte|word|boolean|char|string|real|double|pointer)\b`
examples: ["Integer","Boolean","Pointer"]
style: {"color":"#38bdf8","fontWeight":"600"}

## prototype
status: enabled
regex: `\b(?:self|inherited)\b`
examples: ["Self","inherited"]
style: {"color":"#818cf8","fontStyle":"italic","fontWeight":"800"}

## structural
status: enabled
regex: `\b(?:program|unit|uses|type|record|class|object)\b`
examples: ["program","type","record"]
style: {"color":"#f472b6","fontWeight":"bold","backgroundColor":"rgba(244, 114, 182, 0.15)","border":"1px solid #f472b6"}

## internal
status: enabled
regex: `\b_[A-Za-z0-9_]+\b`
examples: ["_privateValue"]
style: {"color":"#a855f7","fontStyle":"italic","opacity":0.6}

## danger
status: enabled
regex: `\b(?:halt|dispose|freemem|delete|shell|execute)\b`
examples: ["Halt(1)","Dispose(Node)","FreeMem(Buffer)"]
style: {"color":"#ff4d4d","fontWeight":"bold","textDecoration":"underline"}

## functions
status: enabled
regex: `\b[A-Za-z_]\w*(?=\s*\()`
examples: ["Delete(Index)","RemoveTask(0)"]
style: {"color":"#fbbf24","fontWeight":"600"}
