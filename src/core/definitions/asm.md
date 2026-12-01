# x86 Assembly Cognitive Mapping

## alert
status: enabled
regex: `\b(?:ud2|int\s+(?:0x80|\d+)|syscall)\b`
examples: ["ud2","int 0x80","syscall"]
style: {"color":"#ff0055","fontWeight":"900","backgroundColor":"rgba(255, 0, 85, 0.15)","textDecoration":"underline solid #ff0055 2px"}

## logic
status: enabled
regex: `\b(?:cmp|test|je|jne|jz|jnz|jg|jge|jl|jle|ja|jae|jb|jbe)\b`
examples: ["cmp","jne","jz"]
style: {"color":"#00f2ff","fontWeight":"bold","backgroundColor":"rgba(0, 242, 255, 0.1)","border":"1px solid rgba(0, 242, 255, 0.2)","borderRadius":"2px"}

## mutation
status: enabled
regex: `\b(?:mov|lea|add|sub|inc|dec|xor|and|or|xchg|push|pop)\b`
examples: ["mov","add","push"]
style: {"color":"#ff8c00","backgroundColor":"rgba(255, 140, 0, 0.08)","fontWeight":"600"}

## guards
status: enabled
regex: `\b(?:je|jne|jz|jnz|jg|jge|jl|jle|ja|jae|jb|jbe|jmp|loop|ret)\b`
examples: ["jne","jmp","ret"]
style: {"color":"#34d399","fontWeight":"bold","backgroundColor":"rgba(52, 211, 153, 0.12)"}

## anchor
status: enabled
regex: `\b(?:section|global|extern|bits|default)\b`
examples: ["section","global","extern"]
style: {"color":"#ffffff","backgroundColor":"#3f3f46","border":"1px solid #52525b","borderRadius":"3px","fontWeight":"900"}

## interface
status: enabled
regex: `\b(?:global|extern|section)\b`
examples: ["global","extern"]
style: {"color":"#fbbf24","fontWeight":"bold"}

## native
status: enabled
regex: `\b(?:al|ah|ax|eax|rax|bl|bx|ebx|rbx|cl|cx|ecx|rcx|dl|dx|edx|rdx|xmm\d+|ymm\d+|zmm\d+|byte|word|dword|qword)\b`
examples: ["eax","rax","xmm0","qword"]
style: {"color":"#38bdf8","fontWeight":"600"}

## prototype
status: enabled
regex: `\b(?:rax|rbp|rsp|rip|eax|ebp|esp|eip)\b`
examples: ["rsp","rip"]
style: {"color":"#818cf8","fontStyle":"italic","fontWeight":"800"}

## structural
status: enabled
regex: `\b(?:section|global|extern|bits|default)\b`
examples: ["section","global","extern"]
style: {"color":"#f472b6","fontWeight":"bold","backgroundColor":"rgba(244, 114, 182, 0.15)","border":"1px solid #f472b6"}

## internal
status: enabled
regex: `\b_[A-Za-z0-9_]+\b`
examples: ["_start","_exit"]
style: {"color":"#a855f7","fontStyle":"italic","opacity":0.6}

## danger
status: enabled
regex: `\b(?:syscall|int|in|out|cli|sti)\b`
examples: ["syscall","int 0x80","out dx, al"]
style: {"color":"#ff4d4d","fontWeight":"bold","textDecoration":"underline"}

## functions
status: enabled
regex: `\b(?:call|ret)\b`
examples: ["call write_output","ret"]
style: {"color":"#fbbf24","fontWeight":"600"}
